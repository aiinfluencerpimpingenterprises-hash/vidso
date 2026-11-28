/**
 * Outliers: long-form videos doing far better than their own channel usually
 * does, across the faceless channels in lib/outlier-channels.js.
 *
 * Data comes from each channel's public long-form feed (playlist UULF…, the
 * channel's uploads without Shorts): the latest 15 videos with view counts and
 * publish dates. No API key and no YouTube quota.
 *
 * Score = views ÷ what the channel's videos usually have at that age. "Usually"
 * is the median of the channel's other recent videos that are at least two
 * weeks old; a younger video is held to a share of that median (views build
 * up roughly with the log of age, reaching the usual level at about 4 weeks).
 * It is a rule of thumb for spotting breakouts, not a forecast.
 */
import { NICHES, nicheById } from './niches.js'
import { OUTLIER_CHANNELS } from './outlier-channels.js'

export const DAY = 86400000
export const MIN_SCORE = 2
export const MIN_AGE_DAYS = 2
export const WINDOWS = [7, 30, 90]
export const FEED_TTL_MS = 3 * 3600 * 1000

const decode = (t) => String(t || '')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&')

export function feedUrl(channelId) {
  return 'https://www.youtube.com/feeds/videos.xml?playlist_id=UULF' + String(channelId).slice(2)
}

/** Videos from a YouTube Atom feed. */
export function parseFeed(xml) {
  const text = String(xml || '')
  const channelName = decode((text.match(/<author>\s*<name>([^<]*)<\/name>/) || [])[1]).trim()
  return [...text.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const id = (e.match(/<yt:videoId>([\w-]{6,20})<\/yt:videoId>/) || [])[1]
    const views = Number((e.match(/<media:statistics views="(\d+)"/) || [])[1])
    const published = Date.parse((e.match(/<published>([^<]+)<\/published>/) || [])[1] || '')
    if (!id || !Number.isFinite(views) || !Number.isFinite(published)) return null
    return {
      id,
      title: decode((e.match(/<title>([^<]*)<\/title>/) || [])[1]).trim(),
      views,
      published,
      channelId: (e.match(/<yt:channelId>(UC[\w-]{22})<\/yt:channelId>/) || [])[1] || '',
      channelName,
    }
  }).filter(Boolean)
}

export function median(list) {
  const s = list.filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  if (!s.length) return 0
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Share of the usual views a video has at this age (1 from about four weeks on). */
export function ageFactor(days) {
  const d = Math.max(0, Number(days) || 0)
  return Math.min(1, Math.log1p(d) / Math.log1p(28))
}

/** Score every video of one channel against that channel's usual views. */
export function scoreChannel(videos, now = Date.now()) {
  const withAge = videos.map((v) => ({ ...v, ageDays: (now - v.published) / DAY }))
  return withAge.map((v) => {
    const others = withAge.filter((o) => o.id !== v.id)
    let pool = others.filter((o) => o.ageDays >= 14)
    if (pool.length < 4) pool = others.filter((o) => o.ageDays >= 3)
    const usual = pool.length >= 3 ? median(pool.map((o) => o.views)) : 0
    // Under two days old the count mostly reflects subscriber notifications, not a breakout.
    const expected = usual * ageFactor(v.ageDays)
    const score = v.ageDays >= MIN_AGE_DAYS && usual > 0 && expected > 0 ? v.views / expected : 0
    return { ...v, usual: Math.round(usual), score: Math.round(score * 10) / 10 }
  })
}

/** The channels watched for a niche id, or every channel for "all". */
export function channelsFor(niche) {
  if (niche === 'all') {
    const seen = new Map()
    for (const list of Object.values(OUTLIER_CHANNELS)) for (const c of list) if (!seen.has(c.id)) seen.set(c.id, c)
    return [...seen.values()]
  }
  return OUTLIER_CHANNELS[niche] || []
}

export const RESEARCH_NICHES = NICHES.filter((n) => (OUTLIER_CHANNELS[n.id] || []).length).map((n) => ({ id: n.id, name: n.name }))

/** Breakouts, best first: score at least `minScore`, published within `days`. */
export function pickOutliers(scored, { days = 30, minScore = MIN_SCORE, limit = 60 } = {}) {
  return scored
    .filter((v) => v.score >= minScore && v.ageDays <= days)
    .sort((a, b) => b.score - a.score || b.views - a.views)
    .slice(0, limit)
}

const CHANNEL_INFO = new Map(Object.values(OUTLIER_CHANNELS).flat().map((c) => [c.id, c]))

/** "75.8K" → 75800 (subscriber counts as YouTube shows them). */
export function parseCount(text) {
  const m = String(text || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i)
  if (!m) return 0
  return Math.round(Number(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[String(m[2] || '').toUpperCase()] || 1))
}

export function publicVideo(v) {
  const ch = CHANNEL_INFO.get(v.channelId) || {}
  return {
    id: v.id,
    title: v.title,
    url: 'https://www.youtube.com/watch?v=' + v.id,
    thumb: 'https://i.ytimg.com/vi/' + v.id + '/mqdefault.jpg',
    channel: { id: v.channelId, name: v.channelName || ch.name || '', avatar: ch.avatar || '', subs: ch.subs || '' },
    views: v.views,
    usual: v.usual,
    score: v.score,
    // Average views an hour since upload (vidIQ's VPH is the last 48 hours; this is the whole life of the video).
    vph: Math.round(v.views / Math.max(1, v.ageDays * 24)),
    published: new Date(v.published).toISOString(),
    ageDays: Math.round(v.ageDays * 10) / 10,
  }
}

const feedCache = new Map()

/** One channel's long-form feed, cached for a few hours. Never throws. */
export async function loadChannel(channel, { fetchImpl = fetch, now = Date.now(), timeoutMs = 6000 } = {}) {
  const hit = feedCache.get(channel.id)
  if (hit && now - hit.at < FEED_TTL_MS) return hit.videos
  try {
    const res = await fetchImpl(feedUrl(channel.id), {
      headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) throw new Error('feed ' + res.status)
    const videos = parseFeed(await res.text()).map((v) => ({ ...v, channelId: v.channelId || channel.id, channelName: v.channelName || channel.name }))
    feedCache.set(channel.id, { at: now, videos })
    return videos
  } catch (_) {
    return hit ? hit.videos : []
  }
}

async function eachLimit(items, limit, fn) {
  const out = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++
      out[k] = await fn(items[k])
    }
  }))
  return out
}

export function normalizeQuery({ niche = '', days = 30 } = {}) {
  const n = niche === 'all' || OUTLIER_CHANNELS[niche] ? niche : (nicheById(niche) ? niche : 'all')
  const d = WINDOWS.includes(Number(days)) ? Number(days) : 30
  return { niche: channelsFor(n).length ? n : 'all', days: d }
}

/** Outliers for a niche: { niche, days, channels, scanned, updated, videos }. */
export async function findOutliers(query = {}, { fetchImpl = fetch, now = Date.now(), concurrency = 10 } = {}) {
  const { niche, days } = normalizeQuery(query)
  const channels = channelsFor(niche)
  const lists = await eachLimit(channels, concurrency, (c) => loadChannel(c, { fetchImpl, now }))
  const scored = lists.flatMap((videos) => scoreChannel(videos, now))
  const videos = pickOutliers(scored, { days }).map(publicVideo)
  return {
    niche,
    days,
    channels: channels.length,
    scanned: lists.filter((l) => l.length).length,
    updated: new Date(now).toISOString(),
    videos,
  }
}

export const _outlierInternals = { feedCache }
