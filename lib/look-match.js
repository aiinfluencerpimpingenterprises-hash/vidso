/**
 * "Make one like this" copies a YouTube video's look: three frames YouTube keeps
 * from inside the video plus its thumbnail go to a vision model, which picks the
 * closest of our art styles and writes a short description of the art itself.
 * The description goes into every scene prompt; the thumbnail is a reference for
 * the Thumbnail agent.
 *
 * Pure helpers (tested) plus runLookMatch for the server (fal any-llm vision).
 */
import { VISUAL_STYLES, visualStyleById } from './visual-styles.js'
import { callLlm } from './claude.js'

export const LOOK_MODEL = 'anthropic/claude-sonnet-4.5'
export const LOOK_FALLBACK_MODEL = 'google/gemini-2.5-flash-lite' // 2.5 Flash left fal (OpenRouter) in Dec 2026

/** The 11-character id of a YouTube video link, or '' for anything else. */
export function youtubeVideoId(link) {
  const s = String(link || '').trim()
  const m = s.match(/(?:youtu\.be\/|[?&]v=|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})(?![\w-])/)
  return m ? m[1] : ''
}

/**
 * Pictures of a video: YouTube's three auto-picked frames from inside it (about a
 * quarter, half and three quarters in), then the thumbnail. The frames show the
 * scenes' real art; the thumbnail is often a different, louder design.
 */
export function videoPictures(id) {
  if (!/^[\w-]{11}$/.test(String(id || ''))) return { frames: [], thumb: '' }
  const base = 'https://i.ytimg.com/vi/' + id + '/'
  return { frames: ['hq1.jpg', 'hq2.jpg', 'hq3.jpg'].map((f) => base + f), thumb: base + 'hqdefault.jpg' }
}

/** The brief for the vision model. `frames` frames come first, then the thumbnail. */
export function lookPrompt({ frames = 3, title = '' } = {}) {
  const styles = VISUAL_STYLES.map((s) => `${s.id}: ${s.name}`).join('; ')
  return [
    `You are an art director. The first ${frames} image${frames === 1 ? ' is a frame' : 's are frames'} from inside a YouTube video${title ? ` called "${String(title).slice(0, 140)}"` : ''}; the last image is its thumbnail.`,
    'Judge the art style of the video\'s SCENES from the frames (the thumbnail is often a louder, different design, so use it only if the frames are blank or unclear).',
    `Pick the closest art style from this list, by id: ${styles}.`,
    'Then describe the scenes\' look in 25 to 45 words so an illustrator can match it: medium (photo, 2D drawing, 3D render, painting...), line work, colours and palette, shading and lighting, how people and faces are drawn, how detailed the backgrounds are. Describe only the look, never the subject, names, text or brands.',
    'Then describe the thumbnail\'s design in 15 to 30 words: layout, how big the subject is, text treatment (size, colour, outline), colours and contrast. No words from the thumbnail itself.',
    'Return JSON only, no markdown: {"style":"<id>","look":"...","thumb":"..."}',
  ].join('\n')
}

/** Text cut to `max` characters, ending at the last full sentence (or word) inside it. */
export function sentenceCut(text, max) {
  const t = String(text || '')
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.'))
  return end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, '')
}

/** The model's answer: a known style id and two short descriptions, or null. */
export function parseLook(raw) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  let d
  try { d = JSON.parse(m[0]) } catch { return null }
  const clean = (t, max) => String(t || '').replace(/\s+/g, ' ').replace(/["<>]/g, '').trim().slice(0, max)
  const look = sentenceCut(clean(d?.look, 600), 420)
  const style = visualStyleById(String(d?.style || '').trim()) ? String(d.style).trim() : ''
  if (!style && !look) return null
  return { style, look, thumb: clean(d?.thumb, 240) }
}

/** Only the pictures YouTube really has (older or short videos lack some frames). */
async function reachable(urls, fetchImpl) {
  const ok = await Promise.all(urls.map(async (u) => {
    try {
      const r = await fetchImpl(u, { method: 'HEAD' })
      return r.ok ? u : ''
    } catch (_) { return '' }
  }))
  return ok.filter(Boolean)
}

/** Server side: read a video's look. Returns { style, styleName, look, thumbNote, thumb, frames }. */
export async function runLookMatch({ url, title = '', falKey, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('Matching a look is not configured on this deployment.')
  const id = youtubeVideoId(url)
  if (!id) throw new Error('That is not a YouTube video link.')
  const pics = videoPictures(id)
  const frames = await reachable(pics.frames, fetchImpl)
  const [thumb] = await reachable([pics.thumb], fetchImpl)
  const images = [...frames, ...(thumb ? [thumb] : [])]
  if (!images.length) throw new Error('Could not see that video\'s pictures.')
  const prompt = lookPrompt({ frames: frames.length, title })
  let lastError = null
  for (const model of [LOOK_MODEL, LOOK_FALLBACK_MODEL]) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm/vision', {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt, image_urls: images }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.output) throw new Error(data?.detail?.[0]?.msg || data?.error || 'The look model returned nothing')
      const out = parseLook(data.output)
      if (out) {
        const st = visualStyleById(out.style)
        return { style: out.style, styleName: st?.name || '', look: out.look, thumbNote: out.thumb, thumb: thumb || '', frames, model }
      }
      lastError = new Error('The look model gave no usable answer')
    } catch (e) {
      lastError = e
    }
  }
  throw lastError || new Error('Could not read that video\'s look')
}
