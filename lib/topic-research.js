/**
 * What the topic ideas are checked against before they are shown (the user's call, 3 Dec 2026):
 *
 *  1. Viral videos like them. The official YouTube Data API (search.list ordered by views, then videos.list for the
 *     counts and lengths), never YouTube's pages or feeds. Needs YOUTUBE_API_KEY; without it this step is skipped.
 *     A search costs 101 quota units of 10,000 a day, so each one is kept for a day and shared by everyone.
 *  2. Real footage, for documentaries: each idea's archive search phrase is searched in the public-domain archives
 *     (lib/archive-search.js) and the ideas with the most usable photos and film are kept.
 *
 * Server only. Everything here fails soft: a missing key, a quota error or a slow archive just means fewer hints.
 */
import { searchFootage } from './archive-search.js'
import { kvGetJson, kvSetJsonTtl } from './kv.js'

const DAY_S = 86400
const YT = 'https://www.googleapis.com/youtube/v3'
export const VIRAL_LIMIT = 10
/** Long-form only: anything under 3 minutes is a Short or a clip, not the kind of video we make. */
export const VIRAL_MIN_SECONDS = 180
const VIRAL_YEARS = 3

export const youtubeApiKey = (env = process.env) => String(env?.YOUTUBE_API_KEY || '').trim()

/** "PT1H2M3S" → seconds. */
export function isoSeconds(d) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(d || ''))
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0
}

/** Words a YouTube search matches badly: it wants every word, so "famous ships, wrecks and voyages" finds almost nothing. */
const FILLER = new Set('a an the and or of in on at to for with about from how why what who when where that this these those is are was were be its it their my our your very most best greatest famous real true untold amazing incredible interesting strange weird biggest great forgotten lost hidden secret stories story facts videos video channel youtube everyday ordinary people things lived live living told tell tells like behind made make makes work works really just them they into over'.split(' '))
/** What to search YouTube for: the channel idea's key words (at most `words`), plus "documentary" for that type. */
export function viralQuery({ about = '', genre = '' } = {}, words = 3) {
  const what = String(about || '').replace(/^\s*(a\s+)?(youtube\s+)?channel\s+(about|on|with|that)\s+/i, '').toLowerCase()
  const keys = what.replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !FILLER.has(w)).slice(0, words)
  const kind = /documentary/i.test(genre) && !keys.some((w) => w.startsWith('documentar')) ? ['documentary'] : []
  return [...keys, ...kind].join(' ').trim()
}
/** A hit, not just a long video: fewer views than this isn't shown to the topic writer. */
export const VIRAL_MIN_VIEWS = 100000

export function viralSearchUrl(query, key, now = Date.now()) {
  const u = new URL(YT + '/search')
  u.searchParams.set('part', 'snippet')
  u.searchParams.set('type', 'video')
  u.searchParams.set('order', 'viewCount')
  u.searchParams.set('maxResults', '25')
  u.searchParams.set('relevanceLanguage', 'en')
  u.searchParams.set('safeSearch', 'moderate')
  u.searchParams.set('publishedAfter', new Date(now - VIRAL_YEARS * 365 * DAY_S * 1000).toISOString())
  u.searchParams.set('q', String(query || '').slice(0, 100))
  u.searchParams.set('key', key)
  return u.toString()
}

export function videosUrl(ids, key) {
  const u = new URL(YT + '/videos')
  u.searchParams.set('part', 'snippet,statistics,contentDetails')
  u.searchParams.set('id', ids.slice(0, 50).join(','))
  u.searchParams.set('key', key)
  return u.toString()
}

const decode = (t) => String(t || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')

/** The long-form videos with the most views, newest counts first: [{ title, views, channel }]. */
export function pickViral(items = []) {
  return (Array.isArray(items) ? items : [])
    .map((v) => ({ title: decode(v?.snippet?.title).trim(), channel: decode(v?.snippet?.channelTitle).trim(), views: Number(v?.statistics?.viewCount) || 0, seconds: isoSeconds(v?.contentDetails?.duration) }))
    .filter((v) => v.title && v.views >= VIRAL_MIN_VIEWS && v.seconds >= VIRAL_MIN_SECONDS)
    .sort((a, b) => b.views - a.views)
    .slice(0, VIRAL_LIMIT)
    .map(({ title, channel, views }) => ({ title: title.slice(0, 140), channel: channel.slice(0, 60), views }))
}

/** Viral videos for a channel idea, kept for a day. [] when there is no key or anything fails. */
/** One search: the long-form hits for a query. null when YouTube answers with an error (bad key, no quota). */
async function searchOnce(query, key, { fetchImpl, now }) {
  const s = await fetchImpl(viralSearchUrl(query, key, now), { signal: AbortSignal.timeout(8000) })
  if (!s.ok) return null
  const ids = ((await s.json())?.items || []).map((x) => x?.id?.videoId).filter(Boolean)
  if (!ids.length) return []
  const v = await fetchImpl(videosUrl(ids, key), { signal: AbortSignal.timeout(8000) })
  if (!v.ok) return null
  return pickViral((await v.json())?.items)
}

/** Enough hits to learn from; with fewer, the search is tried once more with fewer words. */
export const VIRAL_ENOUGH = 5

/** Viral videos for a channel idea, kept for a day. [] when there is no key or anything fails. */
export async function findViral({ about, genre, env = process.env, fetchImpl = fetch, now = Date.now(), cache = { get: kvGetJson, set: kvSetJsonTtl } } = {}) {
  const key = youtubeApiKey(env)
  const query = viralQuery({ about, genre })
  if (!key || query.length < 3) return []
  const cacheKey = 'yt-viral:' + query.replace(/[^a-z0-9 ]/g, '').slice(0, 120)
  try { const hit = await cache.get(cacheKey); if (Array.isArray(hit)) return hit } catch (_) {}
  try {
    let viral = await searchOnce(query, key, { fetchImpl, now })
    if (viral === null) return []
    const fewer = viralQuery({ about, genre }, 2)
    if (viral.length < VIRAL_ENOUGH && fewer !== query) {
      const more = await searchOnce(fewer, key, { fetchImpl, now })
      if (more) viral = [...viral, ...more.filter((m) => !viral.some((v) => v.title === m.title))].sort((a, b) => b.views - a.views).slice(0, VIRAL_LIMIT)
    }
    try { await cache.set(cacheKey, viral, DAY_S) } catch (_) {}
    return viral
  } catch (_) {
    return []
  }
}

/** "1.2M", "340K": how the prompt shows view counts. */
export function shortCount(n) {
  const x = Number(n) || 0
  return x >= 1e9 ? (x / 1e9).toFixed(1).replace(/\.0$/, '') + 'B' : x >= 1e6 ? (x / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : x >= 1e3 ? Math.round(x / 1e3) + 'K' : String(x)
}

/** Archives that make a documentary real (stock video doesn't count). */
const ARCHIVE_SOURCES = new Set(['nasa', 'commons', 'openverse', 'archive.org', 'dvids'])

/** How much real footage an idea has: usable archive photos and films found for its search phrase (film counts double). */
export async function footageScore(phrase, { fetchImpl = fetch, env = process.env } = {}) {
  if (!String(phrase || '').trim()) return 0
  try {
    const found = await Promise.race([searchFootage({ archive: phrase, fetchImpl, env }), new Promise((r) => setTimeout(() => r([]), 8000))])
    return found.filter((c) => ARCHIVE_SOURCES.has(c.source)).reduce((n, c) => n + (c.kind === 'video' ? 2 : 1), 0)
  } catch (_) {
    return 0
  }
}

/** A documentary needs at least this much real footage found for its topic to be suggested first. */
export const MIN_FOOTAGE = 6

/**
 * Keep the documentary ideas with the most real footage: [{ topic, footage }] sorted, the ones with at least
 * MIN_FOOTAGE first. Every idea is checked at the same time.
 */
export async function rankByFootage(ideas = [], opts = {}) {
  const scored = await Promise.all(ideas.map(async (x) => ({ topic: x.topic, footage: await footageScore(x.archive || x.topic, opts) })))
  return scored.sort((a, b) => (b.footage >= MIN_FOOTAGE) - (a.footage >= MIN_FOOTAGE) || b.footage - a.footage)
}

/**
 * "Let agent choose": channel ideas for each channel type, ranked by how the top videos in that niche did on YouTube
 * (and, for documentaries, by how much real footage the archives have). Each idea has the key words YouTube is
 * searched with; documentaries also have an archive phrase. The ranking is shared by everyone and kept 3 days, so it
 * costs at most about 35 searches every 3 days whatever the traffic.
 */
export const NICHE_IDEAS = {
  history: [
    { idea: 'Channel about how ordinary people lived in ancient Rome', q: 'ancient rome daily life' },
    { idea: 'Channel about the strangest events in medieval history', q: 'medieval history' },
    { idea: 'Channel about the rise and fall of great empires', q: 'rise and fall empire' },
    { idea: 'Channel about the battles that changed history', q: 'battles that changed history' },
    { idea: 'Channel about lost civilisations and what happened to them', q: 'lost civilizations' },
    { idea: 'Channel about everyday life in ancient Egypt', q: 'ancient egypt' },
  ],
  education: [
    { idea: 'Channel that explains how everyday things really work', q: 'how things work' },
    { idea: 'Channel about the psychology behind everyday habits', q: 'psychology habits' },
    { idea: 'Channel explaining how money, banks and the economy actually work', q: 'how economy works' },
    { idea: 'Channel about the science of the human body', q: 'human body science' },
    { idea: 'Channel about how giant engineering projects get built', q: 'engineering megaprojects' },
    { idea: 'Channel that explains space and the universe', q: 'universe explained' },
  ],
  kids: [
    { idea: 'Channel about animals and how they live', q: 'animals for kids' },
    { idea: 'Channel that teaches numbers and letters with fun characters', q: 'numbers letters kids' },
    { idea: 'Channel with gentle bedtime stories', q: 'bedtime stories kids' },
    { idea: 'Channel that answers the questions kids always ask', q: 'science for kids' },
    { idea: 'Channel about dinosaurs for curious kids', q: 'dinosaurs for kids' },
    { idea: 'Channel that shows kids how things are made', q: 'how its made kids' },
  ],
  storytelling: [
    { idea: 'Channel about the rise and fall of famous companies', q: 'rise and fall company' },
    { idea: 'Channel retelling Greek myths as epic stories', q: 'greek mythology stories' },
    { idea: 'Channel with dark fantasy tales told like epics', q: 'dark fantasy story' },
    { idea: "Channel about the lives of history's most ruthless rulers", q: 'ruthless rulers' },
    { idea: 'Channel telling true survival stories', q: 'survival story' },
    { idea: 'Channel about famous heists and the people behind them', q: 'heist story' },
  ],
  documentary: [
    { idea: 'Channel about the events that shaped the 20th century', q: '20th century documentary', archive: '20th century' },
    { idea: 'Channel about the space race and the people behind it', q: 'space race documentary', archive: 'Apollo' },
    { idea: 'Channel about the Great Depression and how people survived it', q: 'great depression documentary', archive: 'Great Depression' },
    { idea: 'Channel about famous ships, wrecks and voyages', q: 'shipwreck documentary', archive: 'shipwreck' },
    { idea: 'Channel about the wars that redrew the map', q: 'world war documentary', archive: 'World War' },
    { idea: 'Channel about the engineering marvels of the last century', q: 'megastructures documentary', archive: 'dam construction' },
    { idea: 'Channel about the disasters that changed how we build', q: 'disaster documentary', archive: 'disaster' },
  ],
}
export const NICHE_TYPES = Object.keys(NICHE_IDEAS)
/** A documentary niche needs at least this much real footage to be suggested. */
export const NICHE_MIN_FOOTAGE = 15
const NICHE_TTL_S = 3 * DAY_S

/** One niche's evidence: its three most-viewed long-form videos (views only) and, for documentaries, its footage. */
async function nicheEvidence(n, { key, fetchImpl, env, now }) {
  const [hits, footage] = await Promise.all([
    key ? searchOnce(n.q, key, { fetchImpl, now }).catch(() => null) : Promise.resolve(null),
    n.archive ? footageScore(n.archive, { fetchImpl, env }) : Promise.resolve(null),
  ])
  const top = (hits || []).slice(0, 3).map((h) => h.views)
  return { idea: n.idea, top, ...(footage === null ? {} : { footage }) }
}

/**
 * Best first: documentaries with too little footage go last, then by the middle of the niche's top three videos, so one
 * freak hit (a music video that matched the words) can't decide it.
 */
export function rankNicheEvidence(list = []) {
  const views = (x) => { const t = [...(x.top || [])].sort((a, b) => b - a); return t.length >= 2 ? t[1] : t[0] || 0 }
  const thin = (x) => x.footage != null && x.footage < NICHE_MIN_FOOTAGE
  return [...list].sort((a, b) => thin(a) - thin(b) || views(b) - views(a))
}

const nicheLoads = new Map() // type → a ranking being worked out, so a burst of visitors runs it once
/** Channel ideas for a type, best first: [{ idea, top: [views…], footage? }]. Kept 3 days; the plain list without a key. */
export async function rankNiches(type, { env = process.env, fetchImpl = fetch, now = Date.now(), cache = { get: kvGetJson, set: kvSetJsonTtl } } = {}) {
  const list = NICHE_IDEAS[type]
  if (!list) return []
  const key = youtubeApiKey(env)
  const cacheKey = 'yt-niches:' + type
  try { const hit = await cache.get(cacheKey); if (Array.isArray(hit) && hit.length) return hit } catch (_) {}
  if (nicheLoads.has(type)) return nicheLoads.get(type)
  const job = (async () => {
    const evidence = await Promise.all(list.map((n) => nicheEvidence(n, { key, fetchImpl, env, now })))
    const ranked = rankNicheEvidence(evidence)
    // Only a ranking with real numbers is kept; without them the next visitor tries again.
    if (ranked.some((x) => x.top.length)) { try { await cache.set(cacheKey, ranked, NICHE_TTL_S) } catch (_) {} }
    return ranked
  })().finally(() => nicheLoads.delete(type))
  nicheLoads.set(type, job)
  return job
}
