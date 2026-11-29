/**
 * Scene agent: turns slices of narration into visual scene descriptions, then
 * joins finished scene images and clips into MP4s with fal's hosted ffmpeg.
 * Server-side only (takes the fal key).
 */

const MAX_PER_CALL = 30

export function scenePrompt({ scenes, topic, styleName, character } = {}) {
  return [
    'You are the art director for a narrated faceless YouTube video. For each numbered narration chunk, write ONE visual scene for an illustrator.',
    topic ? `Video topic: ${String(topic).slice(0, 200)}` : '',
    styleName ? `Art style (do not describe it, it is added later): ${styleName}.` : '',
    character ? `Recurring main character: ${String(character).slice(0, 200)}. Put them in scenes where a person fits, doing what the narration describes.` : '',
    character ? '' : 'Invent ONE main character for this video (age, build, hair, clothes) and describe them with the exact same words in every scene where a person fits, so they look the same throughout.',
    'Rules: show exactly what that chunk is about, as one concrete moment: who or what, doing what, where, from what camera angle. 15 to 40 words each. Vary the shots (wide, close-up, overhead, detail) so consecutive scenes do not look alike. Show moments with people and places, not diagrams, charts, anatomy cutaways or infographics, even for science points (show the person feeling or doing it instead). People are always fully clothed. Keep people, places and eras consistent with the topic. No text, signs, captions, logos or real brand marks in the image. Never depict gore or anything unsafe for YouTube ads.',
    'Narration chunks:',
    ...scenes.map((s) => `${s.i}: ${String(s.text || '').slice(0, 400)}`),
    'Return JSON only, no markdown: {"scenes":[{"i":0,"prompt":"..."}]}',
  ].filter(Boolean).join('\n')
}

/** The same job for stock footage: a short search phrase for each chunk instead of a drawing. */
export function stockPrompt({ scenes, topic } = {}) {
  return [
    'You pick stock footage for a narrated YouTube documentary. For each numbered narration chunk, write ONE search phrase for a stock video library.',
    topic ? `Video topic: ${String(topic).slice(0, 200)}` : '',
    'Rules: 2 to 5 plain words naming something a camera could film that shows what THAT chunk says: the object, place, action or era in it (e.g. "1950s truck at dock", "crane lifting container", "empty warehouse"). Concrete nouns only: no abstract ideas, no names of people or brands, no numbers unless they are a decade. When a chunk is about the past, say the era. Do not repeat the video topic for every chunk: two chunks only share a phrase when they are about the very same thing.',
    'Narration chunks:',
    ...scenes.map((s) => `${s.i}: ${String(s.text || '').slice(0, 300)}`),
    'Return JSON only, no markdown: {"scenes":[{"i":0,"prompt":"search phrase"}]}',
  ].filter(Boolean).join('\n')
}

export function parseScenes(raw, wanted) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return {}
  let data
  try { data = JSON.parse(m[0]) } catch { return {} }
  const out = {}
  for (const s of Array.isArray(data?.scenes) ? data.scenes : []) {
    const i = Number(s?.i)
    const prompt = String(s?.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 400)
    if (Number.isInteger(i) && wanted.has(i) && prompt) out[i] = prompt
  }
  return out
}

async function llm(falKey, prompt, fetchImpl) {
  for (const model of ['anthropic/claude-sonnet-4.5', 'anthropic/claude-haiku-5.5']) {
    try {
      const res = await fetchImpl('https://fal.run/fal-ai/any-llm', {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.output) return data.output
    } catch (_) {}
  }
  return ''
}

/** Scene descriptions for every chunk; chunks the model skips fall back to their own narration. */
export async function runScenePlanner({ scenes, topic, styleName, character, stock = false, falKey, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('Scene agent is not configured on this deployment.')
  const list = (Array.isArray(scenes) ? scenes : []).slice(0, 200).map((s, k) => ({ i: Number.isInteger(s?.i) ? s.i : k, text: String(s?.text || '') }))
  const batches = []
  for (let k = 0; k < list.length; k += MAX_PER_CALL) batches.push(list.slice(k, k + MAX_PER_CALL))
  const results = await Promise.all(batches.map(async (b) => parseScenes(await llm(falKey, stock ? stockPrompt({ scenes: b, topic }) : scenePrompt({ scenes: b, topic, styleName, character }), fetchImpl), new Set(b.map((s) => s.i)))))
  const merged = Object.assign({}, ...results)
  // A stock chunk the model skipped gets no phrase: the caller keeps that shot's original search.
  return list.map((s) => ({ i: s.i, prompt: merged[s.i] || (stock ? '' : 'An illustration of: ' + s.text.slice(0, 220)) }))
}

// fal bills compose by output length, so each still and the whole join are bounded.
export const COMPOSE_SEGMENT_MIN_MS = 200
export const COMPOSE_SEGMENT_MAX_MS = 20000
export const COMPOSE_TOTAL_MAX_MS = 40 * 60 * 1000

/** Each segment held 200ms–20s, and segments past 40 minutes in total dropped. */
export function clampComposeSegments(segments) {
  if (!Array.isArray(segments)) return segments
  const out = []
  let total = 0
  for (const s of segments) {
    const raw = Number(s?.ms)
    if (!Number.isFinite(raw) || raw <= 0) { out.push(s); continue } // runCompose drops these
    const ms = Math.min(COMPOSE_SEGMENT_MAX_MS, Math.max(COMPOSE_SEGMENT_MIN_MS, Math.round(raw)))
    if (total + ms > COMPOSE_TOTAL_MAX_MS) break
    total += ms
    out.push({ ...s, ms })
  }
  return out
}

/** Join scene images/clips into one MP4 (fal ffmpeg compose). */
const COMPOSE_APP = 'fal-ai/ffmpeg-api'
const QUEUE = 'https://queue.fal.run/'

/**
 * Join stills into one MP4 with fal's hosted ffmpeg, through fal's queue so no request
 * has to stay open while it runs (long videos timed out as one synchronous call).
 * - { segments } submits the job and returns { id, ms }.
 * - { id } checks on it: { pending: true } until done, then { url, ms }.
 */
export async function runCompose({ segments, id, ms, falKey, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('Compose is not configured on this deployment.')
  const auth = { Authorization: 'Key ' + falKey }
  if (id) {
    const rid = String(id)
    if (!/^[\w-]{8,80}$/.test(rid)) throw new Error('Bad compose id.')
    const base = `${QUEUE}${COMPOSE_APP}/requests/${encodeURIComponent(rid)}`
    const st = await fetchImpl(base + '/status', { headers: auth })
    const sd = await st.json().catch(() => ({}))
    if (!st.ok) throw new Error(sd?.detail || 'Could not check on the scene join')
    if (sd.status !== 'COMPLETED') return { pending: true, status: sd.status || 'IN_QUEUE' }
    // fal reports a failed job as COMPLETED with an error; that is final, not worth polling again.
    const terminal = (msg) => { const e = new Error(String(msg || 'Could not join the scenes')); e.terminal = true; return e }
    if (sd.error) throw terminal(typeof sd.error === 'string' ? sd.error : sd.error?.message)
    const rr = await fetchImpl(base, { headers: auth })
    const data = await rr.json().catch(() => ({}))
    if (!rr.ok || !data.video_url) {
      const msg = data?.detail?.[0]?.msg || (typeof data?.detail === 'string' ? data.detail : '') || data?.error || 'Could not join the scenes'
      if (rr.status >= 500) throw new Error(msg) // fal itself hiccuped: let the caller check again
      throw terminal(msg)
    }
    return { url: data.video_url, ms: Number(ms) || 0 }
  }
  const list = clampComposeSegments((Array.isArray(segments) ? segments : []).filter((s) => /^https:\/\//.test(String(s?.url || '')) && Number(s?.ms) > 0).slice(0, 80))
  if (!list.length) throw new Error('No scenes to join.')
  let t = 0
  const keyframes = list.map((s) => {
    const k = { url: s.url, timestamp: Math.round(t), duration: Math.round(s.ms) }
    t += s.ms
    return k
  })
  const res = await fetchImpl(`${QUEUE}${COMPOSE_APP}/compose`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    // An image track holds each still for its duration; a video track would show one frame each.
    body: JSON.stringify({ tracks: [{ id: '1', type: 'image', keyframes }] }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.request_id) throw new Error(data?.detail?.[0]?.msg || data?.detail || data?.error || 'Could not start joining the scenes')
  return { id: data.request_id, ms: Math.round(t) }
}
