/**
 * Scene agent: turns slices of narration into visual scene descriptions, then
 * joins finished scene images and clips into MP4s with fal's hosted ffmpeg.
 * Server-side only (takes the fal key).
 */
import { VISUAL_STYLES } from './visual-styles.js'
import { callLlm } from './claude.js'

const MAX_PER_CALL = 16 // small batches run side by side, so a long video is planned in about the time of a short one
const styleByName = (name) => VISUAL_STYLES.find((s) => s.name === name) || null

/**
 * The story bible: who and what keeps coming back in this video, read from the whole script once.
 * Scenes are planned in batches that can't see each other, and each one used to invent its own main
 * character. Every batch now copies the same words from here.
 */
export function biblePrompt({ scenes, topic, styleName, character } = {}) {
  const plan = styleByName(styleName)?.plan
  return [
    'You are the art director for a narrated faceless YouTube video. Read the whole narration and decide what must look the same every time it appears.',
    topic ? `Video topic: ${String(topic).slice(0, 200)}` : '',
    plan ? `About the art style: ${plan}` : '',
    character ? `The main character is already decided: ${String(character).slice(0, 200)}. Do not describe them again.` : '',
    'Return:',
    '- "cast": up to 4 people who appear more than once, main one first. "name" is a short label from the story. "look" is 12 to 25 words: age, build, hair, and one fixed outfit with exact colours, plus one thing that makes them easy to spot. Suit the real time and place. If the narration has no people in it, choose one ordinary person who could live through what it describes.',
    '- "places": up to 5 places the story returns to. "look" is 8 to 16 words: what is in it and what it is made of. Leave out the time of day and the light, which change.',
    '- "objects": up to 3 objects that carry the story. "look" is 5 to 12 words.',
    'Describe only what can be seen. No real brand names, and no likeness of a real person: describe a look, not a celebrity.',
    'Narration:',
    scenes.map((s) => String(s.text || '')).join(' ').slice(0, 24000),
    'Return JSON only, no markdown: {"cast":[{"name":"","look":""}],"places":[{"name":"","look":""}],"objects":[{"name":"","look":""}]}',
  ].filter(Boolean).join('\n')
}

/** The bible as clean short lists, or null when there is nothing to use. */
export function parseBible(raw) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  let data
  try { data = JSON.parse(m[0]) } catch { return null }
  const clean = (list, most) => (Array.isArray(list) ? list : []).map((x) => ({
    name: String(x?.name || '').replace(/\s+/g, ' ').trim().slice(0, 60),
    look: String(x?.look || '').replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '').slice(0, 220),
  })).filter((x) => x.name && x.look).slice(0, most)
  const out = { cast: clean(data?.cast, 4), places: clean(data?.places, 5), objects: clean(data?.objects, 3) }
  return out.cast.length || out.places.length || out.objects.length ? out : null
}

function bibleText(bible) {
  if (!bible) return ''
  const list = (title, xs) => (xs.length ? `${title}\n${xs.map((x) => `- ${x.name}: ${x.look}`).join('\n')}` : '')
  return [
    'STORY BIBLE. The illustrator draws each scene alone and cannot see this list or any other scene. Whenever one of these is in a scene, write out its look in the same words (shorten only what the shot cannot show). Never use just a name, "the same man" or "he".',
    list('Cast:', bible.cast), list('Places:', bible.places), list('Objects:', bible.objects),
  ].filter(Boolean).join('\n')
}

export function scenePrompt({ scenes, topic, styleName, character, bible, before = '' } = {}) {
  const look = styleByName(styleName)
  const plan = look?.plan
  return [
    'You are the art director for a narrated faceless YouTube video. For each numbered narration chunk, write ONE visual scene for an illustrator.',
    topic ? `Video topic: ${String(topic).slice(0, 200)}` : '',
    styleName ? `Art style (do not describe it, it is added later): ${styleName}.` : '',
    plan ? `What this style needs: ${plan}` : '',
    character ? `Recurring main character: ${String(character).slice(0, 200)}. Put them in scenes where a person fits, doing what the narration describes.` : '',
    bibleText(bible),
    character || bible?.cast?.length ? '' : 'Invent ONE main character for this video (age, build, hair, clothes) and describe them with the exact same words in every scene where a person fits, so they look the same throughout.',
    'Rules: show exactly what that chunk is about, as one concrete moment: who or what, doing what, where, from what camera angle. 20 to 55 words each. ' + (look?.teaching
      // Explainer looks (Dec 2026): a body or machine video that never showed the body or machine repeated one person's pose.
      ? 'When a chunk explains how something works, show the thing itself as a clean teaching model, cutaway, cross-section, extreme close-up or size comparison, never a chart, infographic or labelled diagram. '
      : 'Show moments with people and places, not diagrams, charts, anatomy cutaways or infographics, even for science points (show the person feeling or doing it instead). ') + 'Keep people, places and eras consistent with the topic. No text, signs, captions, logos or real brand marks in the image. Never depict gore or anything unsafe for YouTube ads.',
    'Tell it like a film. Start each scene with its shot size. When the story moves somewhere new, open on a wide shot of the place with the main character in it. Then show the person doing one clear thing, then a close-up of the detail that matters: hands, eyes or an object. Never use the same shot size more than twice in a row, and never show the same person in the same pose twice. One subject per picture, with one action that can be seen in a still. Show feelings in the face, hands or posture instead of naming them. Take the time of day and the light from the narration at that point in the story, and keep them until it moves on.',
    'Say how many people are in the picture, and only include people the moment needs. A scene with nobody in it only when its chunk is about a place or an object itself, never two in a row: an empty room is not a scene. If no part of a person is visible, not even a hand, write exactly "nobody in it"; never write that otherwise.',
    'For each scene also write "motion": ' + (look?.acting ? '10 to 24' : '6 to 18') + ' words saying what moves if the picture comes to life for four seconds. The picture is already drawn, so only let what the scene already shows carry on: ' + (look?.acting ? look.acting + ' by the main subject, using only what is already in the picture.' : 'one small, gentle movement of the main subject, even in a storm or a fight.') + ' Name only the main subject: the drawing may have left out smaller things, and naming one makes it appear. Call people just "the man", "the woman" or "the figure", without their clothes or looks. Nobody picks up, puts down, opens or swaps anything, nothing new appears and nobody enters or leaves. No colours, art style, light or shadow changes, camera moves or cuts.',
    before ? `The chunk just before these, for continuity only (do not write a scene for it): ${String(before).slice(0, 300)}` : '',
    'Narration chunks:',
    ...scenes.map((s) => `${s.i}: ${String(s.text || '').slice(0, 400)}`),
    'Return JSON only, no markdown: {"scenes":[{"i":0,"prompt":"...","motion":"..."}]}',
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
    const prompt = String(s?.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 600)
    if (Number.isInteger(i) && wanted.has(i) && prompt) out[i] = prompt
  }
  return out
}

/** What moves in each scene when it is animated (sceneMotionPrompt in lib/visual-styles.js). */
export function parseMotions(raw, wanted) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return {}
  let data
  try { data = JSON.parse(m[0]) } catch { return {} }
  const out = {}
  for (const s of Array.isArray(data?.scenes) ? data.scenes : []) {
    const i = Number(s?.i)
    const motion = typeof s?.motion === 'string' ? s.motion.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    if (Number.isInteger(i) && wanted.has(i) && motion) out[i] = motion
  }
  return out
}

async function llm(falKey, prompt, fetchImpl) {
  for (const model of ['anthropic/claude-sonnet-4.5', 'anthropic/claude-haiku-5.5']) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm', {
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
  // Without a bible (it failed, or the video is only a moment long) each batch still plans on its own.
  const bible = !stock && list.length > 2 ? parseBible(await llm(falKey, biblePrompt({ scenes: list, topic, styleName, character }), fetchImpl)) : null
  const results = await Promise.all(batches.map(async (b, n) => {
    const raw = await llm(falKey, stock ? stockPrompt({ scenes: b, topic }) : scenePrompt({ scenes: b, topic, styleName, character, bible, before: n ? batches[n - 1].at(-1)?.text : '' }), fetchImpl)
    const wanted = new Set(b.map((s) => s.i))
    return { prompts: parseScenes(raw, wanted), motions: stock ? {} : parseMotions(raw, wanted) }
  }))
  const merged = Object.assign({}, ...results.map((r) => r.prompts))
  const motions = Object.assign({}, ...results.map((r) => r.motions))
  // A stock chunk the model skipped gets no phrase: the caller keeps that shot's original search.
  return list.map((s) => ({ i: s.i, prompt: merged[s.i] || (stock ? '' : 'An illustration of: ' + s.text.slice(0, 220)), ...(merged[s.i] && motions[s.i] ? { motion: motions[s.i] } : {}) }))
}

// fal bills compose by output length, so each still and the whole join are bounded.
export const COMPOSE_SEGMENT_MIN_MS = 200
export const COMPOSE_SEGMENT_MAX_MS = 20000
export const COMPOSE_TOTAL_MAX_MS = 40 * 60 * 1000
// How far past the last scene's end the joined video runs (see runCompose).
export const COMPOSE_TAIL_MS = 500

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

/** Check on a queued fal video job: { pending } until done, then { url, ms }. A failed job throws with `terminal`. */
export async function checkFalJob({ app, id, ms, falKey, fetchImpl }) {
  const auth = { Authorization: 'Key ' + falKey }
  const rid = String(id)
  if (!/^[\w-]{8,80}$/.test(rid)) throw new Error('Bad compose id.')
  const base = `${QUEUE}${app}/requests/${encodeURIComponent(rid)}`
  const st = await fetchImpl(base + '/status', { headers: auth })
  const sd = await st.json().catch(() => ({}))
  if (!st.ok) throw new Error(sd?.detail || 'Could not check on the scene join')
  if (sd.status !== 'COMPLETED') return { pending: true, status: sd.status || 'IN_QUEUE' }
  // fal reports a failed job as COMPLETED with an error; that is final, not worth polling again.
  const terminal = (msg) => { const e = new Error(String(msg || 'Could not join the scenes')); e.terminal = true; return e }
  if (sd.error) throw terminal(typeof sd.error === 'string' ? sd.error : sd.error?.message)
  const rr = await fetchImpl(base, { headers: auth })
  const data = await rr.json().catch(() => ({}))
  if (!rr.ok || !(data.video_url || data.video?.url)) {
    const msg = data?.detail?.[0]?.msg || (typeof data?.detail === 'string' ? data.detail : '') || data?.error || 'Could not join the scenes'
    if (rr.status >= 500) throw new Error(msg) // fal itself hiccuped: let the caller check again
    throw terminal(msg)
  }
  return { url: data.video_url || data.video.url, ms: Number(ms) || 0 }
}

/**
 * Join stills into one MP4 with fal's hosted ffmpeg, through fal's queue so no request
 * has to stay open while it runs (long videos timed out as one synchronous call).
 * - { segments } submits the job and returns { id, ms }.
 * - { id } checks on it: { pending: true } until done, then { url, ms }.
 */
export async function runCompose({ segments, id, ms, falKey, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('Compose is not configured on this deployment.')
  const auth = { Authorization: 'Key ' + falKey }
  if (id) return checkFalJob({ app: COMPOSE_APP, id, ms, falKey, fetchImpl })
  const list = clampComposeSegments((Array.isArray(segments) ? segments : []).filter((s) => /^https:\/\//.test(String(s?.url || '')) && Number(s?.ms) > 0).slice(0, 80))
  if (!list.length) throw new Error('No scenes to join.')
  let t = 0
  const keyframes = list.map((s) => {
    const k = { url: s.url, timestamp: Math.round(t), duration: Math.round(s.ms) }
    t += s.ms
    return k
  })
  // compose writes one frame per keyframe, places each by the durations before it (timestamps are ignored) and
  // ignores the last one's duration, so the last scene lasted one frame (a 3-scene Short came out 8.8s of 13.14s,
  // Dec 2026). So the last scene runs a little past its end, so frame rounding can't cut it short (the render trims
  // the extra), and a copy of its picture closes the video there.
  const last = keyframes[keyframes.length - 1]
  last.duration += COMPOSE_TAIL_MS
  keyframes.push({ url: last.url, timestamp: last.timestamp + last.duration, duration: COMPOSE_TAIL_MS })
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

// The tools that put joined pieces together (see lib/scene-join.js for why each is needed).
// fal's status and result addresses use the app's first two parts only.
const JOIN_TOOLS = {
  frames: { app: 'fal-ai/ffmpeg-api', path: '/images-to-video' },
  fit: { app: 'fal-ai/workflow-utilities', path: '/scale-video' },
  trim: { app: 'fal-ai/workflow-utilities', path: '/trim-video' },
  join: { app: 'fal-ai/ffmpeg-api', path: '/merge-videos' },
}
const JOIN_FPS = 24
const httpsUrl = (u) => (/^https:\/\//.test(String(u || '')) ? String(u) : '')

/** The fal input for one step, or null when the request makes no sense. Bounded, like compose. */
export function joinToolInput(op, body = {}) {
  const size = body.aspect === '9:16' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 }
  const url = httpsUrl(body.url)
  const frames = (n, most) => Math.min(most, Math.max(1, Math.round(Number(n) || 0)))
  if (op === 'frames') {
    const images = (Array.isArray(body.images) ? body.images : []).slice(0, 80)
      .map((x) => ({ url: httpsUrl(x?.url), frames: frames(x?.frames, 21 * JOIN_FPS) })).filter((x) => x.url)
    return images.length ? { images, fps: JOIN_FPS } : null
  }
  if (op === 'fit') return url ? { video_url: url, ...size, mode: 'crop' } : null
  if (op === 'trim') {
    // A documentary clip can start part-way into a long film (lib/scene-join.js `from`).
    const start = Math.min(4 * 60 * 60, Math.max(0, Number(body.start) || 0))
    return url ? { video_url: url, start_time: start, end_time: start + frames(body.frames, 60 * JOIN_FPS) / JOIN_FPS } : null
  }
  if (op === 'join') {
    const list = Array.isArray(body.urls) ? body.urls : []
    // Every part must be there: one left out would shift all the pictures after it.
    if (list.length < 2 || list.length > 100 || list.some((u) => !httpsUrl(u))) return null
    return { video_urls: list.map(String), target_fps: JOIN_FPS, resolution: size }
  }
  return null
}

/** One step of joining scenes: starts it ({ id }), or with an id checks on it ({ pending } then { url }). */
export async function runJoinTool({ op, id, body, falKey, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('Compose is not configured on this deployment.')
  const tool = Object.hasOwn(JOIN_TOOLS, String(op)) ? JOIN_TOOLS[op] : null
  const bad = () => { const e = new Error('Bad join request.'); e.terminal = true; return e }
  if (!tool) throw bad()
  if (id) return checkFalJob({ app: tool.app, id, falKey, fetchImpl })
  const input = joinToolInput(op, body)
  if (!input) throw bad()
  const res = await fetchImpl(QUEUE + tool.app + tool.path, {
    method: 'POST',
    headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.request_id) {
    const e = new Error(data?.detail?.[0]?.msg || (typeof data?.detail === 'string' ? data.detail : '') || data?.error || 'Could not start joining the scenes')
    // fal refused what it was sent: asking again won't help. Being busy (or the account's limit) may pass.
    e.terminal = res.status === 400 || res.status === 404 || res.status === 422
    throw e
  }
  return { id: data.request_id }
}
