/**
 * Asks Railway to move files itself: finished videos, pictures, clips, narration and YouTube uploads. Only small
 * requests pass through here, because the website's host charges for every file that does.
 * Server-only. These carry the gate secret, so call them only once the user is known, and for anything that could
 * be used to run up storage, once their plan or their paid job was checked.
 */
import { gateSecretHeader } from './gate-run.js'
import { generationFileName } from './files-gallery.js'

const UPSTREAM = process.env.UPSTREAM_API || 'https://vibrant-patience-production-a7f0.up.railway.app'
const PATHS = /^(?:files\/(?:keep|picture|size|youtube)|faceless\/narration\/join|faceless\/render\/[\w-]{4,80}\/save)$/
const https = (u) => (/^https:\/\//.test(String(u || '')) ? String(u) : '')

export async function railwayMedia(token, path, body, { timeoutMs = 60000, fetchImpl = fetch } = {}) {
  if (!PATHS.test(path)) throw Object.assign(new Error('Unknown file request'), { status: 400 })
  let res
  try {
    res = await fetchImpl(`${UPSTREAM}/api/${path}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...gateSecretHeader() },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (_) {
    throw Object.assign(new Error('TubeOps is busy right now. Try again in a moment.'), { status: 503 })
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw Object.assign(new Error(data?.error || 'TubeOps is busy right now. Try again in a moment.'), { status: res.ok ? 502 : res.status })
  return data
}

/** Put a finished render in storage and resolve its lasting link. Railway saves each one once, so this can be retried. */
export async function saveRenderOnRailway(token, jobId, title, opts = {}) {
  const id = String(jobId || '')
  if (!/^[\w-]{4,80}$/.test(id)) throw Object.assign(new Error('Missing render id.'), { status: 400 })
  const rec = await railwayMedia(token, `faceless/render/${id}/save`, { name: generationFileName('longform', title) }, { timeoutMs: 270000, ...opts })
  if (!https(rec.url)) throw Object.assign(new Error('Could not save the finished video.'), { status: 502 })
  return rec
}

/** Join a narration's parts, in order, and resolve the new link. */
export async function joinNarrationOnRailway(token, urls, opts = {}) {
  const { url } = await railwayMedia(token, 'faceless/narration/join', { urls }, { timeoutMs: 110000, ...opts })
  if (!https(url)) throw Object.assign(new Error('Could not join the narration. Try again.'), { status: 502 })
  return { url }
}

/**
 * Lasting links for what fal just made, in the same order. fal only promises to keep its files for a week.
 * One that can't be copied keeps fal's link, because it is already paid for and still works.
 */
export async function keepFalFiles(token, urls, opts = {}) {
  return Promise.all(urls.map(async (url) => {
    let host = ''
    try { host = new URL(url).hostname } catch (_) {}
    if (host !== 'fal.media' && !host.endsWith('.fal.media')) return url
    try {
      return https((await railwayMedia(token, 'files/keep', { url }, { timeoutMs: 12000, ...opts })).url) || url
    } catch (e) {
      console.warn('[keep] still on fal:', e?.status || '', String(e?.message || '').slice(0, 80))
      return url
    }
  }))
}
