/**
 * Real footage for Documentary videos, from sources anyone may use without permission or credit
 * (the user's call, 3 Dec 2026: free and public-domain only, no web crawling):
 * - NASA's image and video library (not copyrighted; no NASA logos or endorsement are implied)
 * - Wikimedia Commons, public domain and CC0 files only (it holds many Library of Congress and National
 *   Archives scans; the Library of Congress site itself refuses automated searches)
 * - Openverse: public-domain and CC0 photos from Flickr (including the Flickr Commons archives) and others
 * - Internet Archive: films from its public-domain collections only (Prelinger, Universal Newsreels, FedFlix and US
 *   government films). Its licence labels are set by whoever uploaded, and some "public domain" ones aren't.
 * - DVIDS: US military and Defense Department video and photos (public domain; needs DVIDS_API_KEY)
 * - Pixabay: stock video, like Pexels (free to use; needs PIXABAY_API_KEY)
 * Pexels stock video comes through Railway (faceless/broll/search), which holds its key.
 *
 * Every result is one candidate: { source, kind: 'photo' | 'video', url, thumb, title, width, height, duration, credit }.
 * Server side only (the search sites don't allow calls from our pages).
 */

// Wikimedia asks automated clients to say who they are. A generic name, no personal details.
const UA = 'TubeOps/1.0 (https://www.tubeops.pro)'
const WAIT_MS = 12000
/**
 * Wikimedia refuses fal's downloader (checked 3 Dec 2026), so a Commons picture is never used from its own link:
 * the picker sees a small copy sent inline (commonsInline), and the one that is used is copied into our storage
 * by Railway first (/api/faceless/footage/mirror). Photos only.
 */
export const COMMONS_ON = true

/** A Commons file on Wikimedia's file servers (upload. or thumb.), over https: the only links that get copied. */
export function isCommonsFile(raw) {
  let u
  try { u = new URL(String(raw || '')) } catch (_) { return false }
  return u.protocol === 'https:' && ['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(u.hostname) && !u.username && !u.password && !u.port &&
    /^\/wikipedia\/commons\/(thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/[^/]+(\/[^/]+)?$/.test(u.pathname)
}

/** The same Commons picture at another width (Wikimedia serves 330, 500, 960, 1280 and 1920 wide). */
export function commonsSized(raw, width) {
  if (!isCommonsFile(raw)) return ''
  const u = new URL(raw)
  u.search = ''
  const m = u.pathname.match(/^\/wikipedia\/commons\/(?:thumb\/)?([0-9a-f]\/[0-9a-f]{2})\/([^/]+)/)
  if (!m) return ''
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${m[1]}/${m[2]}/${width}px-${m[2]}`
}

/**
 * A Commons picture for the vision picker, sent inline (fal and Anthropic can't fetch Wikimedia themselves): its
 * 500-wide copy, 1 MB at most, as a data address. '' when it can't be read, so the picture is left out.
 */
export async function commonsInline(raw, fetchImpl = fetch) {
  const url = commonsSized(raw, 500)
  if (!url) return ''
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': UA }, redirect: 'error', signal: AbortSignal.timeout(8000) })
    if (!res.ok) return ''
    const type = String(res.headers.get('content-type') || '').split(';')[0].trim()
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return ''
    const buf = Buffer.from(await res.arrayBuffer())
    return buf.length && buf.length <= 1024 * 1024 ? `data:${type};base64,${buf.toString('base64')}` : ''
  } catch (_) {
    return ''
  }
}

const https = (u) => String(u || '').replace(/^http:\/\//, 'https://')
const clip = (s, n = 140) => String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n)

async function getJson(url, fetchImpl, tries = 2) {
  for (let k = 1; ; k++) {
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(WAIT_MS) })
      if (res.ok) return await res.json()
      // A busy archive (429 or 5xx) gets one more go; anything else is final.
      if (k >= tries || !(res.status === 429 || res.status >= 500)) throw new Error(`${new URL(url).hostname} said ${res.status}`)
    } catch (e) {
      if (k >= tries || /said 4\d\d/.test(e?.message || '')) throw e
    }
    await new Promise((r) => setTimeout(r, 800 * k))
  }
}

/** NASA: photos and videos. A video's files are listed in its own collection file, so only the first few are opened. */
export function nasaSearchUrl(query, { videos = true } = {}) {
  const u = new URL('https://images-api.nasa.gov/search')
  u.searchParams.set('q', String(query || '').slice(0, 100))
  u.searchParams.set('media_type', videos ? 'image,video' : 'image')
  u.searchParams.set('page_size', '12')
  return u.toString()
}

/** The best MP4 in a NASA video's file list: a 'large' or 'medium' copy, never the huge original. */
export function nasaVideoFile(files = []) {
  const mp4 = (Array.isArray(files) ? files : []).map(String).filter((f) => /\.mp4$/i.test(f))
  return https(mp4.find((f) => /~large\.mp4$/i.test(f)) || mp4.find((f) => /~medium\.mp4$/i.test(f)) || mp4.find((f) => /~mobile\.mp4$/i.test(f)) || '')
}

export function nasaCandidates(data) {
  const items = Array.isArray(data?.collection?.items) ? data.collection.items : []
  return items.map((it) => {
    const m = Array.isArray(it?.data) ? it.data[0] : null
    const thumb = https((Array.isArray(it?.links) ? it.links : []).find((l) => l?.href && l.render === 'image')?.href || it?.links?.[0]?.href || '')
    if (!m || !thumb) return null
    const kind = m.media_type === 'video' ? 'video' : m.media_type === 'image' ? 'photo' : ''
    if (!kind) return null
    return {
      source: 'nasa',
      kind,
      // A photo is used as it is; a video's file is found later (nasaVideoFile), only for the ones worth opening.
      // The 'large' copy fills a 1080p screen; the original can be 6 MB or more.
      url: kind === 'photo' ? thumb.replace(/~(thumb|small|medium|orig)\.jpg$/i, '~large.jpg') : '',
      files: kind === 'video' ? https(it.href || '') : '',
      thumb,
      title: clip(m.title),
      date: String(m.date_created || '').slice(0, 10),
      credit: 'NASA',
    }
  }).filter(Boolean)
}

/** Licences we can use with no credit and no conditions. Anything else is left out. */
export function freeToUse(licence) {
  const l = String(licence || '').toLowerCase().trim()
  return /^(public domain|pd\b|pd-|cc0|cc-zero|no restrictions|no known copyright)/.test(l) || l === 'pdm'
}

export function commonsSearchUrl(query, { videos = false } = {}) {
  const u = new URL('https://commons.wikimedia.org/w/api.php')
  u.searchParams.set('action', 'query')
  u.searchParams.set('format', 'json')
  u.searchParams.set('generator', 'search')
  u.searchParams.set('gsrsearch', (videos ? 'filetype:video ' : 'filetype:bitmap ') + String(query || '').slice(0, 100))
  u.searchParams.set('gsrnamespace', '6')
  u.searchParams.set('gsrlimit', '15')
  u.searchParams.set('prop', 'imageinfo')
  u.searchParams.set('iiprop', 'url|size|mime|extmetadata')
  u.searchParams.set('iiurlwidth', '1920')
  u.searchParams.set('origin', '*')
  return u.toString()
}

export function commonsCandidates(data) {
  const pages = Object.values(data?.query?.pages || {})
  return pages.map((p) => {
    const ii = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null
    if (!ii) return null
    const md = ii.extmetadata || {}
    if (!freeToUse(md.LicenseShortName?.value || md.License?.value)) return null
    const mime = String(ii.mime || '')
    const video = /^video\//.test(mime)
    if (!video && !/^image\/(jpeg|png|webp)$/.test(mime)) return null
    // Too small to fill a 1080p screen.
    if (!video && Math.max(Number(ii.width) || 0, Number(ii.height) || 0) < 800) return null
    return {
      source: 'commons',
      kind: video ? 'video' : 'photo',
      url: https(video ? ii.url : (ii.thumburl || ii.url)),
      thumb: https(ii.thumburl || ''),
      title: clip(String(p.title || '').replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ')),
      date: clip(md.DateTimeOriginal?.value, 20),
      width: Number(ii.thumbwidth || ii.width) || 0,
      height: Number(ii.thumbheight || ii.height) || 0,
      duration: Number(md.Duration?.value || ii.duration) || 0,
      credit: 'Wikimedia Commons',
    }
  }).filter((c) => c && (c.kind === 'photo' || c.url))
}

// ── Openverse ────────────────────────────────────────────────────────────────
export function openverseSearchUrl(query) {
  const u = new URL('https://api.openverse.org/v1/images/')
  u.searchParams.set('q', String(query || '').slice(0, 100))
  u.searchParams.set('license', 'cc0,pdm')
  u.searchParams.set('page_size', '12')
  u.searchParams.set('mature', 'false')
  return u.toString()
}

const WIKIMEDIA = /(^|\.)wikimedia\.org$|(^|\.)wikipedia\.org$/i
export function openverseCandidates(data) {
  return (Array.isArray(data?.results) ? data.results : []).map((r) => {
    const url = https(r?.url)
    let host = ''
    try { host = new URL(url).hostname } catch (_) { return null }
    // fal can't download from Wikimedia (see COMMONS_ON); anything not public domain or CC0 is left out.
    if (!url || WIKIMEDIA.test(host) || !['cc0', 'pdm'].includes(String(r.license || '').toLowerCase())) return null
    if (Math.max(Number(r.width) || 0, Number(r.height) || 0) && Math.max(Number(r.width) || 0, Number(r.height) || 0) < 800) return null
    return {
      source: 'openverse',
      kind: 'photo',
      url,
      thumb: url, // the picture itself: Openverse's own thumbnails go through its rate-limited API
      title: clip(r.title),
      width: Number(r.width) || 0,
      height: Number(r.height) || 0,
      credit: clip(r.source || 'Openverse', 40),
    }
  }).filter(Boolean)
}

/**
 * Openverse lets apps without an account search only a little each day. With OPENVERSE_CLIENT_ID and
 * OPENVERSE_CLIENT_SECRET set (free, from Openverse), a token raises that; it is kept until it expires.
 */
let openverseToken = { value: '', until: 0 }
async function openverseHeaders(fetchImpl, env) {
  const id = String(env?.OPENVERSE_CLIENT_ID || '').trim()
  const secret = String(env?.OPENVERSE_CLIENT_SECRET || '').trim()
  if (!id || !secret) return {}
  if (openverseToken.value && Date.now() < openverseToken.until) return { Authorization: 'Bearer ' + openverseToken.value }
  try {
    const res = await fetchImpl('https://api.openverse.org/v1/auth_tokens/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secret }).toString(),
      signal: AbortSignal.timeout(WAIT_MS),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.access_token) return {}
    openverseToken = { value: data.access_token, until: Date.now() + Math.max(60, (Number(data.expires_in) || 3600) - 300) * 1000 }
    return { Authorization: 'Bearer ' + openverseToken.value }
  } catch (_) {
    return {}
  }
}

async function searchOpenverse(query, fetchImpl, env) {
  const headers = { 'User-Agent': UA, Accept: 'application/json', ...(await openverseHeaders(fetchImpl, env)) }
  const res = await fetchImpl(openverseSearchUrl(query), { headers, signal: AbortSignal.timeout(WAIT_MS) })
  if (!res.ok) throw new Error('openverse said ' + res.status)
  return openverseCandidates(await res.json())
}

// ── Internet Archive ─────────────────────────────────────────────────────────
/** Collections that are public domain as a whole (government works, or given to the public domain). */
export const ARCHIVE_COLLECTIONS = ['prelinger', 'universal_newsreels', 'FedFlix', 'usgovfilms']
export function archiveOrgSearchUrl(query) {
  const u = new URL('https://archive.org/advancedsearch.php')
  const q = String(query || '').replace(/["()\\:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
  u.searchParams.set('q', `(${q}) AND mediatype:movies AND collection:(${ARCHIVE_COLLECTIONS.join(' OR ')})`)
  for (const f of ['identifier', 'title', 'year']) u.searchParams.append('fl[]', f)
  u.searchParams.set('rows', '3')
  u.searchParams.set('output', 'json')
  return u.toString()
}

/**
 * One film's candidates: a few moments in it, each with the frame the Archive keeps at that second (so the vision
 * check sees exactly what would be shown) and the second to start from. Title cards at the very start are skipped.
 */
export function archiveOrgCandidates(meta, { most = 3 } = {}) {
  const id = String(meta?.metadata?.identifier || '')
  const collections = [].concat(meta?.metadata?.collection || []).map(String)
  if (!id || !collections.some((c) => ARCHIVE_COLLECTIONS.includes(c))) return []
  const files = Array.isArray(meta?.files) ? meta.files : []
  // The sharpest MP4 it has (some items only have a 240p '512kb' copy besides the original).
  const video = files.filter((f) => /\.mp4$/i.test(f.name)).sort((x, y) => (Number(y.height) || (/512kb/i.test(y.name) ? 240 : 480)) - (Number(x.height) || (/512kb/i.test(x.name) ? 240 : 480)))[0]
  const length = Number(video?.length) || 0
  if (!video || length < 12) return []
  const frames = files.map((f) => ({ name: f.name, at: Number((String(f.name).match(/\.thumbs\/.*_(\d{6})\.jpg$/) || [])[1]) }))
    .filter((f) => Number.isFinite(f.at) && f.at >= 8 && f.at <= length - 6)
  if (!frames.length) return []
  const step = Math.max(1, Math.floor(frames.length / most))
  const base = 'https://archive.org/download/' + encodeURIComponent(id) + '/'
  const title = clip(Array.isArray(meta.metadata.title) ? meta.metadata.title[0] : meta.metadata.title)
  return frames.filter((_, k) => k % step === 0).slice(0, most).map((f) => ({
    source: 'archive.org',
    kind: 'video',
    url: base + video.name.split('/').map(encodeURIComponent).join('/'),
    thumb: base + f.name.split('/').map(encodeURIComponent).join('/'),
    start: f.at,
    title: title + ' (at ' + f.at + 's)',
    date: clip(meta.metadata.year || meta.metadata.date, 10),
    duration: length - f.at,
    height: Number(video.height) || (/512kb/i.test(video.name) ? 240 : 480),
    credit: 'Internet Archive',
  }))
}

async function searchArchiveOrg(query, fetchImpl) {
  const docs = (await getJson(archiveOrgSearchUrl(query), fetchImpl))?.response?.docs || []
  const metas = await Promise.allSettled(docs.slice(0, 2).map((d) => getJson('https://archive.org/metadata/' + encodeURIComponent(d.identifier), fetchImpl)))
  return metas.flatMap((r) => (r.status === 'fulfilled' ? archiveOrgCandidates(r.value) : []))
}

// ── DVIDS (US Defense Department media, public domain) ──────────────────────
/** Search results carry a small thumbnail; the files come from the asset API, opened only for the one picked. */
export function dvidsSearchUrl(query, key, { aspect = '16:9' } = {}) {
  const u = new URL('https://api.dvidshub.net/search')
  u.searchParams.set('api_key', key)
  u.searchParams.set('q', String(query || '').slice(0, 100))
  u.searchParams.append('type[]', 'video')
  u.searchParams.append('type[]', 'image')
  u.searchParams.set('aspect_ratio', aspect === '9:16' ? 'portrait' : 'landscape')
  u.searchParams.set('max_results', '8')
  // 640-wide thumbnails, big enough for the vision check (the default is 122x92).
  u.searchParams.set('thumb_width', '640')
  u.searchParams.set('thumb_quality', '85')
  return u.toString()
}

export function dvidsCandidates(data) {
  return (Array.isArray(data?.results) ? data.results : []).map((r) => {
    const kind = r?.type === 'video' ? 'video' : r?.type === 'image' ? 'photo' : ''
    const id = String(r?.id || '')
    const thumb = https(typeof r?.thumbnail === 'string' ? r.thumbnail : r?.thumbnail?.url)
    if (!kind || !id || !thumb) return null
    return {
      source: 'dvids',
      kind,
      url: '',
      // The asset is opened with our key on the server only, so the key never reaches a page.
      files: 'dvids:' + id,
      thumb,
      title: clip(r.title),
      date: String(r.date_published || '').slice(0, 10),
      width: Number(r.width) || 0,
      height: Number(r.height) || 0,
      duration: Number(r.duration) || 0,
      credit: 'DVIDS',
    }
  }).filter(Boolean)
}

/** The asset's file: a photo's full image, or a video's MP4 at 720 to 1080 lines where it has one. */
export function dvidsFile(asset) {
  const a = asset?.results || asset || {}
  if (Array.isArray(a.files)) {
    const mp4 = a.files.filter((f) => f?.src && /mp4/i.test(String(f.type || f.src)))
    const best = mp4.filter((f) => Number(f.height) >= 480 && Number(f.height) <= 1080).sort((x, y) => Number(y.height) - Number(x.height))[0]
      || mp4.sort((x, y) => Number(x.height) - Number(y.height))[0]
    return best ? { url: https(best.src), height: Number(best.height) || 0 } : null
  }
  return a.image ? { url: https(a.image), height: Number(a.dimensions?.height) || 0 } : null
}

async function searchDvids(query, fetchImpl, env) {
  const key = String(env?.DVIDS_API_KEY || '').trim()
  if (!key) return []
  return dvidsCandidates(await getJson(dvidsSearchUrl(query, key), fetchImpl))
}

// ── Pixabay (stock video) ───────────────────────────────────────────────────
export function pixabayVideoUrl(query, key) {
  const u = new URL('https://pixabay.com/api/videos/')
  u.searchParams.set('key', key)
  u.searchParams.set('q', String(query || '').slice(0, 100))
  u.searchParams.set('per_page', '6')
  u.searchParams.set('safesearch', 'true')
  return u.toString()
}

export function pixabayCandidates(data) {
  return (Array.isArray(data?.hits) ? data.hits : []).map((h) => {
    const v = h?.videos || {}
    // 1080p ('large') or 720p ('medium'), never the 4K original sizes some have.
    const file = [v.large, v.medium].find((f) => f?.url && Number(f.height) <= 1080) || v.medium || v.small
    const thumb = https(v.medium?.thumbnail || v.small?.thumbnail || v.large?.thumbnail || '')
    if (!file?.url || !thumb) return null
    return {
      source: 'pixabay',
      kind: 'video',
      url: https(file.url),
      thumb,
      title: clip(h.tags),
      width: Number(file.width) || 0,
      height: Number(file.height) || 0,
      duration: Number(h.duration) || 0,
      credit: h.user ? 'Pixabay / ' + clip(h.user, 60) : 'Pixabay',
    }
  }).filter(Boolean)
}

async function searchPixabay(query, fetchImpl, env) {
  const key = String(env?.PIXABAY_API_KEY || '').trim()
  if (!key) return []
  return pixabayCandidates(await getJson(pixabayVideoUrl(query, key), fetchImpl))
}

/** Pexels results from Railway's faceless/broll/search, in the same shape. */
export function pexelsCandidates(clips = []) {
  return (Array.isArray(clips) ? clips : []).filter((c) => c?.url).map((c) => ({
    source: 'pexels',
    kind: 'video',
    url: https(c.url),
    thumb: https(c.preview || ''),
    title: clip(c.query || ''),
    width: Number(c.width) || 0,
    height: Number(c.height) || 0,
    duration: Number(c.duration) || 0,
    credit: c.photographer ? 'Pexels / ' + clip(c.photographer, 60) : 'Pexels',
  }))
}

/**
 * Search everything for one shot. `archive` is the phrase for old or official footage (it may be '') and
 * `stock` the one for modern stock video. `pexels(query)` returns Railway's clips. A source that fails is skipped.
 */
export async function searchFootage({ archive = '', stock = '', pexels, fetchImpl = fetch, env = typeof process !== 'undefined' ? process.env : {} } = {}) {
  const jobs = []
  if (archive) {
    jobs.push(archiveSearch(archive, fetchImpl, env).then(async (found) => {
      // A very specific phrase ("RMS Titanic Southampton 1912") can find nothing: try its first words.
      const shorter = archive.split(' ').filter((w) => !/^\d{4}s?$/.test(w)).slice(0, 2).join(' ')
      return found.length >= 3 || !shorter || shorter === archive ? found : found.concat(await archiveSearch(shorter, fetchImpl, env))
    }))
  }
  if (stock && pexels) jobs.push(Promise.resolve(pexels(stock)).then(pexelsCandidates))
  if (stock) jobs.push(searchPixabay(stock, fetchImpl, env))
  const found = (await Promise.allSettled(jobs)).flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
  const seen = new Set()
  return found.filter((c) => c.thumb && !seen.has(c.thumb) && seen.add(c.thumb))
}

async function archiveSearch(query, fetchImpl, env) {
  const parts = await Promise.allSettled([
    getJson(nasaSearchUrl(query), fetchImpl).then(nasaCandidates),
    searchOpenverse(query, fetchImpl, env),
    searchArchiveOrg(query, fetchImpl),
    searchDvids(query, fetchImpl, env),
    ...(COMMONS_ON ? [getJson(commonsSearchUrl(query), fetchImpl).then((d) => commonsCandidates(d).filter((c) => c.kind === 'photo'))] : []),
  ])
  return parts.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
}

/**
 * True when a file really downloads (fal and the renderer fetch it later). NASA doesn't make every size of every
 * photo, and a guessed link failed the whole join (Dec 2026), so every picked file is checked first.
 */
export async function reachable(url, fetchImpl = fetch) {
  if (!/^https:\/\//.test(String(url || ''))) return false
  for (const opts of [{ method: 'HEAD' }, { method: 'GET', headers: { Range: 'bytes=0-0' } }]) {
    try {
      const res = await fetchImpl(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) }, redirect: 'follow', signal: AbortSignal.timeout(8000) })
      try { await res.body?.cancel?.() } catch (_) {}
      if (res.ok || res.status === 206) return true
      if (![403, 405, 501].includes(res.status)) return false // a HEAD some servers refuse: try a one-byte GET
    } catch (_) {}
  }
  return false
}

/** A NASA photo's sizes, biggest that fills 1080p first: not every photo has all of them. */
export const nasaPhotoSizes = (url) => ['~large.jpg', '~medium.jpg', '~orig.jpg', '~small.jpg'].map((s) => String(url).replace(/~(thumb|small|medium|large|orig)\.jpg$/i, s))

/** Open a chosen NASA video's or DVIDS asset's file list and return the candidate with its file (or null). */
export async function withVideoFile(c, fetchImpl = fetch, env = typeof process !== 'undefined' ? process.env : {}) {
  // A NASA photo: the first size that really exists.
  if (c?.source === 'nasa' && c.kind === 'photo' && c.url) {
    for (const u of nasaPhotoSizes(c.url)) if (await reachable(u, fetchImpl)) return { ...c, url: u }
    return null
  }
  if (c?.url || !c?.files) return c
  try {
    if (c.source === 'dvids') {
      const key = String(env?.DVIDS_API_KEY || '').trim()
      if (!key) return null
      const u = new URL('https://api.dvidshub.net/asset')
      u.searchParams.set('id', c.files.replace(/^dvids:/, ''))
      u.searchParams.set('api_key', key)
      const file = dvidsFile(await getJson(u.toString(), fetchImpl))
      if (!file || (c.kind === 'video' && file.height && file.height < 360)) return null
      return { ...c, url: file.url }
    }
    if (c.source !== 'nasa' || c.kind !== 'video') return c
    const url = nasaVideoFile(await getJson(c.files, fetchImpl))
    return url ? { ...c, url } : null
  } catch (_) {
    return null
  }
}
