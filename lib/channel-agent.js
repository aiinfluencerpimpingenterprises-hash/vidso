/**
 * Channel agent: names a new channel and suggests its first episodes, from the
 * genre and what the user says the channel is about. Used by the Manager's
 * setup right after signup. The model returns JSON that is validated here.
 */
import { visualStyleById } from './visual-styles.js'
import { callLlm } from './claude.js'

export const CHANNEL_GENRES = ['education', 'history', 'storytelling', 'mystery', 'documentary', 'kids']

/**
 * How each channel type bends the same idea. "Channel about scams" as Kids is a channel that teaches
 * children to spot tricks; as History it is famous swindles of the past; as Storytelling, one con per video.
 */
export const FORMAT_BRIEF = {
  education: 'EDUCATION: every video explains how or why something works, so the viewer leaves knowing something useful. Titles promise an explanation ("How…", "Why…", "The psychology of…"). The name sounds like a place to learn.',
  history: 'HISTORY: every video is about a real event, person or period from the past, with its year or era. Take the subject back in time: its origins, its most famous cases, how it changed. Titles name the event and when. The name sounds like an archive or a chronicle.',
  storytelling: 'STORYTELLING: every video tells ONE true story from start to finish, with a person, what they wanted and what happened. Titles name who and what was at stake ("How a… ", "The man who…"). The name sounds like tales or stories.',
  kids: 'KIDS: the audience is children aged 5 to 10 and their parents. Everything is friendly, safe and simple: short words, fun comparisons, things a child meets in their own life (toys, school, games, pets). Whatever the subject, turn it into something a child can learn from and enjoy; nothing scary, violent or adult. Titles are playful and clear. The name is playful and says it is for kids.',
  mystery: 'MYSTERY: every video is a case, a disappearance or something unexplained, told so the viewer wants the answer. Titles pose the puzzle. The name sounds like case files.',
  documentary: 'DOCUMENTARY: every video shows a real place, machine, animal or event in detail, like a film crew was there. Titles name the real thing. The name sounds like a documentary series.',
}
const formatOf = (genre) => FORMAT_BRIEF[String(genre || '').trim().toLowerCase()] || ''

/** Titles to steer clear of: the channel's episodes and the ideas already shown. Newest last, kept short. */
export const cleanAvoid = (list) => (Array.isArray(list) ? list : []).map((t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(-24)

/** One model gets this long before the other is tried (an answer usually takes 10 to 17 seconds). */
export const MODEL_WAIT_MS = 25000

/**
 * The kinds of topic that win for the channels a look comes from (lib/visual-styles.js `topics`): a 3D explainer channel
 * gets "how splinters get unstuck" questions, not a lecture title. Only for the looks that have them.
 */
export function styleTopicsBrief(style) {
  const s = style ? visualStyleById(style) : null
  if (!s?.topics || s.id !== style) return ''
  return `Its videos are made in the "${s.name}" look. The topics that work best for channels in this look: ${s.topics} Every topic must be one of these kinds and still fit what the channel is about. Write them the way those channels title their hits: short (3 to 8 words), about one concrete thing or moment a viewer has seen, felt or wondered about, never a textbook chapter, and never the title of a well-known existing video.`
}

export function channelPrompt({ genre, about, niche, reference = [], avoid = [], style = '' } = {}) {
  const used = cleanAvoid(avoid)
  return [
    'You help someone start a long-form faceless YouTube channel.',
    formatOf(genre) ? `They picked this channel type, and it decides the whole channel. ${formatOf(genre)} The name and all four topics must clearly belong to this type; the same subject under another type would get a different name and different topics.` : genre ? `Genre: ${String(genre).slice(0, 40)}.` : '',
    `What the channel is about, in their words: """${String(about || '').slice(0, 300)}"""`,
    niche ? `Niche: ${String(niche).slice(0, 60)}.` : '',
    styleTopicsBrief(style),
    reference.length ? `They want a channel like one with these recent titles. Match their format and tone, but never copy a title or the channel's name:\n${reference.slice(0, 8).map((t) => '- ' + String(t).slice(0, 140)).join('\n')}` : '',
    used.length ? `They already have these titles. Every topic must be about a different subject, not the same person, event or story under another title:\n${used.map((t) => '- ' + t).join('\n')}` : '',
    'Name: 2 to 3 words, memorable, easy to say and spell, fits the genre, no emoji, no hashtags, no "TV" or "Channel", not the name of an existing famous channel or brand.',
    'Topics: 4 first-episode video titles for this channel, each 4 to 12 words, specific and curiosity-driven, varied (not four of the same kind), no clickbait words like "shocking" or "insane", no emoji, no ALL CAPS, no claims you cannot back up.',
    `genre: the format that fits best, one of ${CHANNEL_GENRES.join(', ')} (education explains, history tells the past, storytelling tells one story per video, mystery covers cases and the unexplained, documentary shows real places, nature and engineering, kids is for children).`,
    formatOf(genre) ? `Return "genre":"${String(genre).trim().toLowerCase()}".` : '',
    'Return JSON only, no markdown: {"name":"...","genre":"...","topics":["...","...","...","..."]}',
  ].filter(Boolean).join('\n')
}

export function parseChannelResponse(raw, { avoid = [] } = {}) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  let data
  try { data = JSON.parse(m[0]) } catch { return null }
  const clean = (t, max) => String(t || '').replace(/[#\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').replace(/\s+/g, ' ').trim().replace(/^["“']|["”']$/g, '').slice(0, max)
  const name = clean(data?.name, 40)
  const seen = new Set(cleanAvoid(avoid).map((t) => t.toLowerCase()))
  const topics = []
  for (const t of Array.isArray(data?.topics) ? data.topics : []) {
    const x = clean(t, 120)
    if (x.length < 8 || seen.has(x.toLowerCase())) continue
    seen.add(x.toLowerCase())
    topics.push(x)
    if (topics.length >= 4) break
  }
  if (!name || topics.length < 2) return null
  const genre = CHANNEL_GENRES.includes(String(data?.genre || '').toLowerCase()) ? String(data.genre).toLowerCase() : ''
  return { name, genre, topics }
}

export const CHANNEL_MODEL = 'anthropic/claude-sonnet-4.5'
export const CHANNEL_FALLBACK_MODEL = 'anthropic/claude-haiku-5.5'

export async function runChannelAgent({ genre, about, niche, reference = [], avoid = [], style = '', falKey, model, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('Channel agent is not configured on this deployment.')
  if (String(about || '').trim().length < 3) throw new Error('Say what the channel is about.')
  const prompt = channelPrompt({ genre, about, niche, reference, avoid, style })
  let lastError = null
  for (const m of [model || CHANNEL_MODEL, CHANNEL_FALLBACK_MODEL].filter((x, i, a) => a.indexOf(x) === i)) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm', {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: m, prompt }),
        signal: AbortSignal.timeout(MODEL_WAIT_MS), // a stuck model must not stop the other one being tried
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.output) throw new Error(data?.detail?.[0]?.msg || data?.error || 'Channel model returned nothing')
      const out = parseChannelResponse(data.output, { avoid })
      if (out) return { ...out, model: m }
      lastError = new Error('Channel model returned no usable name')
    } catch (e) {
      lastError = e
    }
  }
  throw lastError || new Error('Channel agent failed')
}
