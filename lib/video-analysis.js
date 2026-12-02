/**
 * Analyze a video: paste a YouTube link and get a score for its title, thumbnail, hook and pacing,
 * each with the reason and one fix, plus the moments where viewers likely leave.
 *
 * What it reads: the video's public page (title, views, length, channel), the channel's feed (what
 * its videos usually get), the thumbnail and three frames, and the spoken words with their times
 * (the browser gets those from the transcription service and sends them along).
 *
 * The scores judge craft against what faceless breakout videos share. They are not a forecast of
 * views, and the attention line is an estimate, not YouTube's own retention graph.
 *
 * Pure helpers (tested in tests/video-analysis.test.mjs) plus runVideoAnalysis for the server.
 */
import { youtubeVideoId, videoPictures, sentenceCut, LOOK_MODEL, LOOK_FALLBACK_MODEL } from './look-match.js'
import { DAY, ageFactor, loadChannel, median, parseCount } from './outliers.js'
import { checkRetention, clock } from './retention-check.js'
import { scoreHook } from './viral-playbook.js'
import { callLlm } from './claude.js'

export const AREAS = [
  { id: 'title', name: 'Title', weight: 25 },
  { id: 'thumbnail', name: 'Thumbnail', weight: 25 },
  { id: 'hook', name: 'Hook', weight: 30 },
  { id: 'pacing', name: 'Pacing', weight: 20 },
]
const AREA_IDS = AREAS.map((a) => a.id)

/** "Strong" from 80, "Good" from 65, "Mixed" from 45, else "Weak". */
export function band(score) {
  const s = Number(score) || 0
  return s >= 80 ? 'strong' : s >= 65 ? 'good' : s >= 45 ? 'mixed' : 'weak'
}
export const BAND_NAME = { strong: 'Strong', good: 'Good', mixed: 'Mixed', weak: 'Weak' }

/** The JSON object that follows `marker` in a page's source, or null. */
export function jsonAfter(html, marker) {
  const text = String(html || '')
  const from = text.indexOf(marker)
  if (from < 0) return null
  const start = text.indexOf('{', from + marker.length)
  if (start < 0) return null
  let depth = 0
  let inStr = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (ch === '\\') i++
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) {
      try { return JSON.parse(text.slice(start, i + 1)) } catch { return null }
    }
  }
  return null
}

/** What a video's public page says about it, or null when the page holds no video. */
export function parseWatchPage(html) {
  const p = jsonAfter(html, 'ytInitialPlayerResponse')
  const d = p?.videoDetails
  if (!d?.videoId || !d?.title) return null
  const micro = p?.microformat?.playerMicroformatRenderer || {}
  const published = Date.parse(micro.publishDate || micro.uploadDate || '')
  const subs = (String(html).match(/"subscriberCountText":\{.{0,300}?"simpleText":"([^"]+)"/) || [])[1] || ''
  const num = (v) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : null)
  return {
    id: d.videoId,
    title: String(d.title),
    channel: String(d.author || ''),
    channelId: /^UC[\w-]{22}$/.test(d.channelId || '') ? d.channelId : '',
    seconds: num(d.lengthSeconds) || 0,
    views: num(d.viewCount),
    likes: num(micro.likeCount),
    published: Number.isFinite(published) ? new Date(published).toISOString() : '',
    description: String(d.shortDescription || '').slice(0, 1500),
    keywords: (Array.isArray(d.keywords) ? d.keywords : []).slice(0, 20).map(String),
    category: String(micro.category || ''),
    subs: subs ? parseCount(subs) : null,
    live: !!d.isLiveContent,
  }
}

/** How the video is doing next to what this channel's other videos usually get at the same age. */
export function compareToChannel(video, feed = [], now = Date.now()) {
  const published = Date.parse(video?.published || '')
  const views = Number(video?.views)
  const others = (Array.isArray(feed) ? feed : []).filter((v) => v.id !== video?.id).map((v) => ({ ...v, ageDays: (now - v.published) / DAY }))
  let pool = others.filter((o) => o.ageDays >= 14)
  if (pool.length < 4) pool = others.filter((o) => o.ageDays >= 3)
  if (pool.length < 3 || !Number.isFinite(published) || !Number.isFinite(views)) return null
  const usual = median(pool.map((o) => o.views))
  const ageDays = Math.max(0, (now - published) / DAY)
  // Under two days old the count mostly reflects subscriber notifications (same rule as the Breakouts list).
  if (ageDays < 2) return null
  const expected = usual * ageFactor(ageDays)
  if (!(expected > 0)) return null
  return { usual: Math.round(usual), multiple: Math.round((views / expected) * 10) / 10, sample: pool.length, ageDays: Math.round(ageDays * 10) / 10 }
}

/** Caption file text → [{ at, end, text }] in seconds. */
export function parseSrt(srt) {
  const sec = (t) => { const m = String(t).match(/(\d+):(\d+):(\d+)[,.](\d+)/); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number('0.' + m[4]) : NaN }
  return String(srt || '').replace(/\r/g, '').split(/\n{2,}/).map((block) => {
    const rows = block.split('\n').map((r) => r.trim()).filter(Boolean)
    const k = rows.findIndex((r) => r.includes('-->'))
    if (k < 0) return null
    const [a, b] = rows[k].split('-->')
    const text = rows.slice(k + 1).join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    const at = sec(a)
    if (!text || !Number.isFinite(at)) return null
    return { at, end: Number.isFinite(sec(b)) ? sec(b) : at, text }
  }).filter(Boolean)
}

/** Caption lines grouped into parts of about `every` seconds, for the retention check. */
export function transcriptParts(lines = [], every = 60) {
  const parts = []
  for (const l of lines) {
    const last = parts[parts.length - 1]
    if (!last || l.at - last.at >= every) parts.push({ at: l.at, heading: clock(l.at), text: l.text })
    else last.text += ' ' + l.text
  }
  return parts
}

/** The spoken words of the first `seconds` seconds. */
export function openingWords(lines = [], seconds = 30) {
  return lines.filter((l) => l.at < seconds).map((l) => l.text).join(' ').trim()
}

/**
 * The words with their times, short enough for the model: the first 90 seconds in full, then the
 * rest thinned evenly so a long video still fits in `max` characters.
 */
export function transcriptForModel(lines = [], max = 22000) {
  const row = (l) => `[${clock(l.at)}] ${l.text}`
  const head = lines.filter((l) => l.at < 90)
  const rest = lines.filter((l) => l.at >= 90)
  const out = head.map(row)
  let used = out.join('\n').length
  const restLen = rest.reduce((n, l) => n + l.text.length + 9, 0)
  const keepEvery = Math.max(1, Math.ceil(restLen / Math.max(1, max - used)))
  // Thin in runs of three lines so what is kept still reads as speech.
  for (let i = 0; i < rest.length; i += 3) {
    if (Math.floor(i / 3) % keepEvery !== 0) continue
    for (const l of rest.slice(i, i + 3)) { const r = row(l); if (used + r.length > max) break; out.push(r); used += r.length + 1 }
  }
  return { text: out.join('\n'), thinned: keepEvery > 1 }
}

/** What can be measured from the words alone: speed, hook score, and the retention check's findings. */
export function measureWords(lines = [], { title = '', seconds = 0 } = {}) {
  if (!lines.length) return null
  const total = lines.reduce((n, l) => n + l.text.split(/\s+/).filter(Boolean).length, 0)
  const length = Math.max(Number(seconds) || 0, lines[lines.length - 1].end || lines[lines.length - 1].at)
  const spoken = lines.reduce((n, l) => n + Math.max(0, (l.end || l.at) - l.at), 0)
  const check = checkRetention({ title, sections: transcriptParts(lines), duration: length })
  const opening = openingWords(lines, 15)
  return {
    words: total,
    wpm: length > 0 ? Math.round(total / (length / 60)) : 0,
    silent: length > 0 ? Math.max(0, Math.round((1 - spoken / length) * 100)) : 0,
    firstWordAt: Math.round(lines[0].at * 10) / 10,
    hook: scoreHook(opening),
    opening,
    check: { score: check.score, checks: (check.checks || []).filter((c) => c.id !== 'scenes').map((c) => ({ id: c.id, label: c.label, status: c.status, detail: c.detail, at: Math.round(c.at || 0) })) },
  }
}

/** The brief for the vision model. Images: the thumbnail first, then frames from inside the video. */
export function analysisPrompt({ facts = {}, compare = null, measured = null, transcript = '', thinned = false, frames = 0 } = {}) {
  const has = !!transcript
  const mins = facts.seconds ? `${Math.floor(facts.seconds / 60)}:${String(facts.seconds % 60).padStart(2, '0')}` : 'unknown'
  const lines = [
    'You review YouTube videos for a creator who makes faceless, narrated videos. Be specific and honest: a score of 50 means average for YouTube, 80+ means clearly strong, under 40 means it is hurting the video. Do not flatter.',
    '',
    `Title: "${String(facts.title || '').slice(0, 200)}" (${String(facts.title || '').length} characters)`,
    `Channel: ${facts.channel || 'unknown'}${facts.subs ? ` (${facts.subs} subscribers)` : ''}`,
    `Length: ${mins}. Views: ${facts.views ?? 'unknown'}.${compare ? ` This channel's videos usually have ${compare.usual} views at a similar age, so this one is at ${compare.multiple}x its usual.` : ''}`,
    facts.description ? `Description starts: "${String(facts.description).replace(/\s+/g, ' ').slice(0, 300)}"` : '',
    '',
    `The first image is the thumbnail.${frames ? ` The next ${frames} image${frames === 1 ? ' is a frame' : 's are frames'} from inside the video (about a quarter, half and three quarters in).` : ''}`,
  ]
  if (has) {
    lines.push('', `The spoken words with times${thinned ? ' (the first 90 seconds in full, the rest thinned)' : ''}:`, transcript)
    if (measured) {
      lines.push('', `Measured: ${measured.wpm} words a minute; the first word is spoken at ${measured.firstWordAt}s.`)
      const weak = measured.check.checks.filter((c) => c.status !== 'good').map((c) => `- ${c.label}${c.at ? ' at ' + clock(c.at) : ''}: ${c.detail}`)
      if (weak.length) lines.push('An automatic check of the words found:', ...weak)
    }
  } else {
    lines.push('', 'The spoken words could not be read, so judge only the title and thumbnail. Leave hook and pacing out.')
  }
  lines.push(
    '',
    'Score each area from 0 to 100:',
    '- title: does it make a stranger curious, is it clear and specific, under about 60 characters, no empty hype.',
    '- thumbnail: one clear subject, readable at phone size, strong contrast, 0 to 4 big words, and it adds to the title rather than repeating it.',
    has ? '- hook: the first 30 seconds. Does it prove the title straight away, open on something concrete, raise a question, and skip greetings and intros.' : '',
    has ? '- pacing: does something new happen every 10 to 30 seconds, is there a turn or tease every minute or two, any slow stretch, and does it end without a long wrap-up.' : '',
    '',
    'For each area give "why" (one or two plain sentences on what you saw, quoting the video where it helps) and "fix" (the single most useful change, concrete enough to act on, at most 45 words; if nothing needs fixing say what to keep doing).',
    has ? 'Then list up to 6 "moments": times where viewers likely leave ("drop") or lean in ("strong"), each with a note of at most 35 words that says what happens there and, for a drop, how to fix it. Use real times from the words.' : '',
    'Then give 3 better "titles" for the same video (keep its topic and promise, under 60 characters each), and a "summary" of one sentence: the main thing holding this video back, or what makes it work.',
    'Write for someone who is not technical. Short plain sentences. No dashes used as punctuation, no hashtags, no emoji.',
    '',
    'Return JSON only, no markdown:',
    `{"title":{"score":0,"why":"","fix":""},"thumbnail":{"score":0,"why":"","fix":""},${has ? '"hook":{"score":0,"why":"","fix":""},"pacing":{"score":0,"why":"","fix":""},"moments":[{"at":"0:00","kind":"drop","note":""}],' : ''}"titles":["","",""],"summary":""}`,
  )
  return lines.join('\n').replace(/\n{3,}/g, '\n\n')
}

const tidy = (t, max) => sentenceCut(String(t || '').replace(/\s+/g, ' ').replace(/\s[—–]\s/g, ', ').replace(/[<>]/g, '').trim(), max)
const seconds = (t) => {
  if (Number.isFinite(Number(t)) && String(t).trim() !== '') return Number(t)
  const p = String(t || '').trim().split(':').map(Number)
  if (!p.length || p.some((n) => !Number.isFinite(n))) return NaN
  return p.reduce((a, n) => a * 60 + n, 0)
}

/** The model's answer made safe: scores clamped, text tidied, moments inside the video. Or null. */
export function parseAnalysis(raw, { seconds: length = 0, words = true } = {}) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  let d
  try { d = JSON.parse(m[0]) } catch { return null }
  const areas = {}
  for (const id of AREA_IDS) {
    if (!words && (id === 'hook' || id === 'pacing')) continue
    const a = d?.[id]
    const score = Number(a?.score)
    if (!a || !Number.isFinite(score)) continue
    areas[id] = { score: Math.max(0, Math.min(100, Math.round(score))), why: tidy(a.why, 520), fix: tidy(a.fix, 520) }
  }
  if (!areas.title && !areas.thumbnail) return null
  const moments = (words && Array.isArray(d?.moments) ? d.moments : []).map((x) => {
    const at = seconds(x?.at)
    const note = tidy(x?.note, 400)
    if (!Number.isFinite(at) || at < 0 || (length > 0 && at > length) || !note) return null
    return { at: Math.round(at), kind: x?.kind === 'strong' ? 'strong' : 'drop', note }
  }).filter(Boolean).sort((a, b) => a.at - b.at).slice(0, 6)
  const titles = (Array.isArray(d?.titles) ? d.titles : []).map((t) => tidy(t, 100).replace(/^["'“]|["'”]$/g, '')).filter(Boolean).slice(0, 3)
  return { areas, moments, titles, summary: tidy(d?.summary, 300) }
}

/** One number for the whole video from the areas that were scored. */
export function overallScore(areas = {}) {
  let sum = 0
  let weight = 0
  for (const a of AREAS) {
    const s = areas[a.id]?.score
    if (!Number.isFinite(s)) continue
    sum += s * a.weight
    weight += a.weight
  }
  return weight ? Math.round(sum / weight) : 0
}

/**
 * An estimated attention line, 0-100 at `points` evenly spaced times. The shape is the usual one
 * (a fast fall in the first 30 seconds, then a slow slide); the hook score sets how deep the first
 * fall goes, each "drop" moment takes a step down and each "strong" moment slows the slide.
 */
export function attentionCurve({ seconds: length = 0, hook = 50, pacing = 50, moments = [], points = 60 } = {}) {
  const total = Math.max(1, Number(length) || 0)
  const n = Math.max(2, points)
  const after30 = 42 + (Math.max(0, Math.min(100, hook)) / 100) * 38 // 42%..80% still watching after the hook
  const end = after30 * (0.35 + (Math.max(0, Math.min(100, pacing)) / 100) * 0.35) // 35%..70% of those reach the end
  const out = []
  for (let i = 0; i < n; i++) {
    const t = (total * i) / (n - 1)
    let v = t <= 30 ? 100 - (100 - after30) * (1 - Math.exp(-t / 9)) / (1 - Math.exp(-30 / 9)) : after30 - (after30 - end) * Math.pow((t - 30) / Math.max(1, total - 30), 0.8)
    for (const m of moments) {
      if (m.at > t) continue
      const since = t - m.at
      if (m.kind === 'drop') v -= 4 * Math.min(1, since / Math.max(4, total * 0.02))
      else v += 2.5 * Math.exp(-since / Math.max(20, total * 0.1))
    }
    out.push({ t: Math.round(t), v: Math.round(Math.max(2, Math.min(100, v)) * 10) / 10 })
  }
  // Viewers never come back once gone: the line only falls.
  for (let i = 1; i < out.length; i++) out[i].v = Math.min(out[i].v, out[i - 1].v)
  return out
}

async function reachable(urls, fetchImpl) {
  const ok = await Promise.all(urls.map(async (u) => {
    try { const r = await fetchImpl(u, { method: 'HEAD', signal: AbortSignal.timeout(5000) }); return r.ok ? u : '' } catch (_) { return '' }
  }))
  return ok.filter(Boolean)
}

/** The video's public facts. `hint` ({ title, uploader, duration }) fills in when the page can't be read. */
export async function loadVideoFacts(id, { hint = {}, fetchImpl = fetch } = {}) {
  let facts = null
  try {
    const res = await fetchImpl('https://www.youtube.com/watch?v=' + id + '&hl=en', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1' },
      signal: AbortSignal.timeout(9000),
    })
    if (res.ok) facts = parseWatchPage(await res.text())
  } catch (_) {}
  if (!facts) {
    let o = null
    try {
      const res = await fetchImpl('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id), { signal: AbortSignal.timeout(6000) })
      if (res.ok) o = await res.json()
    } catch (_) {}
    const title = String(o?.title || hint.title || '').slice(0, 200)
    if (!title) return null
    facts = { id, title, channel: String(o?.author_name || hint.uploader || '').slice(0, 100), channelId: '', seconds: Math.round(Number(hint.duration) || 0), views: null, likes: null, published: '', description: '', keywords: [], category: '', subs: null, live: false, partial: true }
  }
  return facts
}

/**
 * Server side: analyze one video. `transcript` is the caption file text (SRT) the browser got from
 * the transcription service, or '' when the words could not be read.
 */
export async function runVideoAnalysis({ url, transcript = '', hint = {}, falKey, fetchImpl = fetch, now = Date.now() } = {}) {
  if (!falKey) throw new Error('The analyzer is not configured on this deployment.')
  const id = youtubeVideoId(url)
  if (!id) throw new Error('That is not a YouTube video link.')
  const facts = await loadVideoFacts(id, { hint, fetchImpl })
  if (!facts) throw new Error('Could not open that video. Check the link, and that the video is public.')
  const feed = facts.channelId ? await loadChannel({ id: facts.channelId, name: facts.channel }, { fetchImpl, now }) : []
  const compare = compareToChannel(facts, feed, now)

  const lines = parseSrt(transcript)
  if (!facts.seconds && lines.length) facts.seconds = Math.round(lines[lines.length - 1].end)
  const measured = measureWords(lines, { title: facts.title, seconds: facts.seconds })
  const forModel = transcriptForModel(lines)

  const pics = videoPictures(id)
  const base = 'https://i.ytimg.com/vi/' + id + '/'
  const [thumb] = await reachable([base + 'maxresdefault.jpg', base + 'sddefault.jpg', pics.thumb], fetchImpl)
  if (!thumb) throw new Error('Could not see that video\'s thumbnail.')
  const frames = await reachable(pics.frames, fetchImpl)
  const prompt = analysisPrompt({ facts, compare, measured, transcript: forModel.text, thinned: forModel.thinned, frames: frames.length })

  let out = null
  let lastError = null
  let used = ''
  for (const model of [LOOK_MODEL, LOOK_FALLBACK_MODEL]) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm/vision', {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt, image_urls: [thumb, ...frames] }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.output) throw new Error(data?.detail?.[0]?.msg || data?.error || 'The analyzer returned nothing')
      out = parseAnalysis(data.output, { seconds: facts.seconds, words: lines.length > 0 })
      if (out) { used = model; break }
      lastError = new Error('The analyzer gave no usable answer')
    } catch (e) { lastError = e }
  }
  if (!out) throw lastError || new Error('Could not analyze that video')

  return {
    video: { ...facts, url: 'https://www.youtube.com/watch?v=' + id, thumb, frames },
    compare,
    score: overallScore(out.areas),
    areas: AREAS.filter((a) => out.areas[a.id]).map((a) => ({ id: a.id, name: a.name, ...out.areas[a.id], band: band(out.areas[a.id].score) })),
    moments: out.moments,
    titles: out.titles,
    summary: out.summary,
    words: measured ? { count: measured.words, wpm: measured.wpm, firstWordAt: measured.firstWordAt } : null,
    curve: lines.length ? attentionCurve({ seconds: facts.seconds, hook: out.areas.hook?.score, pacing: out.areas.pacing?.score, moments: out.moments }) : [],
    model: used,
    at: new Date(now).toISOString(),
  }
}
