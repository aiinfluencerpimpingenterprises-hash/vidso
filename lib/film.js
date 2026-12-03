/**
 * The film look, for fully animated videos: shots cut on the narration's words, planned as one film, and each
 * drawn with Nano Banana 2 from reference pictures of the people, places and objects in it.
 * Pure helpers, shared by server runs (lib/video-run.js), videos made in the tab (dashboard) and the planner
 * (lib/film-agent.js). How it was tested is in the comments where it matters (Dec 2026).
 */
import { MAX_SCENES, planScenes, sceneMotionPrompt, styleSample, visualModeById, visualStyleById, withoutColours } from './visual-styles.js'

/** Draws the shots and their references. */
// Nano Banana 2.1, like every other scene since 2 Dec 2026 (it was Nano Banana 2).
export const FILM_IMAGE_MODEL = 'nano-banana-2.1'
/** The most reference pictures one shot is drawn from. */
export const MAX_SHOT_REFS = 9

/**
 * How each style is lit. The painted rules below made the fairy tale look rich, but they would break a style
 * that is flat, black and white, or on a plain background, so each one only gets what suits it.
 * - painted: rich painted light and deep colour
 * - lit: film light, in the style's own colours and finish
 * - plain: the style's own light and detail; it only gains the shots and the references
 * A style that isn't listed keeps the look videos had before.
 */
export const FILM_STYLES = {
  dark_fantasy: 'painted', grim_fantasy: 'painted',
  comic: 'lit', paper_diorama: 'lit', mannequin: 'lit',
  '3d': 'plain', pencil: 'plain', watercolor: 'plain', cutout: 'plain', clay: 'plain', flat: 'plain', kids_book: 'plain',
  // Tested in Dec 2026 and left as they were: 'collage' (every shot came out as the same busy layout) and
  // 'stickman_cartoon' (right style, but its reactions were less expressive).
}

/** What some styles lose when they are directed like a painted film. Said to the planner and with every picture. */
export const FILM_NOTES = {
  '3d': 'It is always bright, colourful and cheerful, with soft, even light: rooms are tidy and pleasant, evenings glow warmly, and night is a clear, rich blue. Never dark, grimy or realistic. Faces are rounded and stylised.',
  pencil: 'Only black, white and grey, with plenty of clean white. Light, screens and glows are white or pale grey, never blue or any other colour. Shade only a few shapes.',
  kids_book: 'It is for small children: always bright, gentle and friendly, with big simple shapes and clean flat colours. Night is a soft, light blue with everything easy to see, never black. Show characters whole or from the waist up, with round friendly faces. No extreme close-ups, harsh angles or scary shapes.',
  cutout: 'Every single thing, people, animals, fur, wings, bark, sky and light too, is a flat shape cut from paper, lying in layers. Fur and crowds are a few simple cut shapes. Nothing is fluffy, round, realistic or out of focus. It is one single scene, never two pictures.',
}
/** 'painted', 'lit' or 'plain'. */
export const filmKind = (style) => FILM_STYLES[visualStyleById(style)?.id] || 'plain'
export const filmNote = (style) => FILM_NOTES[visualStyleById(style)?.id] || ''

/** True for a video made with the film look: every scene animated, in a style it suits, with its own look. */
export function usesFilm({ style, mode, look } = {}) {
  const s = visualStyleById(style)
  return visualModeById(mode).animateEvery === 1 && !!s && Object.hasOwn(FILM_STYLES, s.id) && !String(look?.note || look || '').trim()
}

// ── Cutting on the words ────────────────────────────────────────────────────
const FPS = 24
/**
 * A "4 second" clip really has 107 frames (4.46s) and a "3 second" one 73 (3.04s), at the same price, so shots
 * can be that long. `each` is what a minute is priced at: a video never gets more shots than that.
 */
const PACE = {
  normal: { target: 4, min: 2.4, frames: 107, each: 4 },
  rapid: { target: 2.5, min: 1.6, frames: 73, each: 2.5 },
}
function paceOf(pace, seconds) {
  void pace // no pace to pick any more (lib/visual-styles.js SCENE_PACES)
  const p = PACE.normal
  if (Math.round(seconds / p.each) <= MAX_SCENES) return p
  // A long rapid video would go past the most scenes there can be, so its shots get a little longer.
  const each = seconds / MAX_SCENES
  return { target: each, min: Math.min(2, each), frames: PACE.normal.frames, each }
}

/** The most shots a film this long has, which is what it is priced on. */
export function filmShotCount(seconds, pace = 'normal') {
  const n = Number(seconds)
  return Number.isFinite(n) && n > 0 ? Math.max(1, Math.round(n / paceOf(pace, n).each)) : 0
}

/** The most reference pictures a film this long draws: a longer story has more people and places in it. */
export function filmRefCount(seconds) {
  const n = Number(seconds)
  return Number.isFinite(n) && n > 0 ? Math.min(14, Math.max(3, Math.round(3 + 3.5 * Math.sqrt(n / 60)))) : 0
}

/** The longest clip a shot in a film this long can need. */
export const filmLongestClip = (seconds, pace = 'normal') => (paceOf(pace, Number(seconds) || 0).frames <= 73 ? 3 : 4)

/** How long a clip to make for a shot: 3 seconds is enough up to 73 frames. */
export const filmClipSeconds = (shot) => (Math.round(shot.end * FPS) - Math.round(shot.start * FPS) <= 73 ? 3 : 4)

/** The narration's words with their times. When those are missing or incomplete, they are spread by length. */
export function timedWords(words, text, duration) {
  const total = Number(duration) || 0
  const all = String(text || '').split(/\s+/).filter(Boolean)
  const real = (Array.isArray(words) ? words : [])
    .map((w) => ({ text: String(w?.text ?? w?.word ?? '').trim(), start: Number(w?.start), end: Number(w?.end) }))
    .filter((w) => w.text && w.start >= 0 && w.end >= w.start && w.start < total)
    .sort((a, b) => a.start - b.start)
  if (real.length >= all.length * 0.85 && real.length && real[real.length - 1].end > total * 0.8) return real
  const weight = all.map((w) => w.length + 2 + (/[.!?。！？]["”’]?$/.test(w) ? 6 : /[,;:]["”’]?$/.test(w) ? 3 : 0))
  const sum = weight.reduce((a, b) => a + b, 0) || 1
  let t = 0
  return all.map((w, k) => {
    const start = t
    t += (weight[k] / sum) * total
    return { text: w, start, end: t }
  })
}

const WEAK = /^(?:the|a|an|of|to|in|on|at|for|with|and|or|but|her|his|its|their|was|were|is|had|has|that|this|only|just)$/i

/** Every way of cutting is scored and the best kept: near `target` long, at a sentence end, else a comma, else a pause. */
function bestCuts(ws, total, { target, min, frames }) {
  const n = ws.length
  const max = frames / FPS
  // A cut lands just before the next word is said, so a pause belongs to the shot before it.
  const at = (i) => (i <= 0 ? 0 : i >= n ? total : Math.min(total, Math.max(ws[i - 1].end, ws[i].start - 0.12)))
  const join = (i) => {
    if (i === n) return 0
    const t = ws[i - 1].text
    const gap = ws[i].start - ws[i - 1].end
    const base = /[.!?。！？]["”’]?$/.test(t) ? 0 : /[,;:—、]["”’]?$/.test(t) ? 0.25 : gap > 0.28 ? 0.6 : 1.6
    return base + (base && WEAK.test(ws[i].text.replace(/\W/g, '')) ? 1.2 : 0)
  }
  const best = [{ cost: 0, from: -1 }]
  for (let j = 1; j <= n; j++) {
    for (let i = j - 1; i >= 0; i--) {
      const len = at(j) - at(i)
      if (len > max + 2.5 && i < j - 1) break
      const size = Math.abs(len - target) * 0.7 + Math.max(0, min - len) * 4 + Math.max(0, len - max) * 6
      const cost = best[i].cost + size + join(j)
      if (!best[j] || cost < best[j].cost) best[j] = { cost, from: i }
    }
  }
  const spans = []
  for (let j = n; j > 0; j = best[j].from) spans.unshift([best[j].from, j])
  // A long pause can't be split by words: it is shared between shots that each fit a clip.
  return spans.flatMap(([i, j]) => {
    const a = Math.round(at(i) * FPS)
    const b = Math.round(at(j) * FPS)
    const parts = Math.max(1, Math.ceil((b - a) / frames))
    const cut = (x) => Math.round(a + ((b - a) * x) / parts)
    return Array.from({ length: parts }, (_, x) => ({ a: cut(x), b: cut(x + 1), text: ws.slice(i, j).map((w) => w.text).join(' '), ...(parts > 1 ? { part: x + 1, parts } : {}) }))
  }).filter((s) => s.b > s.a)
}

/** The film's shots: { i, start, end, text } with no gaps, each short enough for its clip, and never more than it is priced on. */
export function cutShots({ words, text, duration, pace = 'normal' } = {}) {
  const total = Number(duration) || 0
  const ws = timedWords(words, text, total)
  if (!(total > 0) || !ws.length) return []
  const p = paceOf(pace, total)
  const most = filmShotCount(total, pace)
  // Longer shots are tried until there are no more than the video is priced on.
  for (const target of [p.target, p.target + (p.frames / FPS - p.target) / 2, p.frames / FPS]) {
    const cuts = bestCuts(ws, total, { ...p, target })
    if (cuts.length && cuts.length <= most) {
      return cuts.map((c, i) => ({
        i,
        start: +(c.a / FPS).toFixed(3),
        end: i === cuts.length - 1 ? total : +(c.b / FPS).toFixed(3),
        text: c.text,
        ...(c.parts ? { part: c.part, parts: c.parts } : {}),
      }))
    }
  }
  return planScenes({ text: ws.map((w) => w.text).join(' '), duration: total, pace, mode: 'cinematic' })
    .map(({ animate, ...s }) => s)
}

// ── The film's people, places and objects ───────────────────────────────────
const KINDS = ['cast', 'places', 'objects']
const KIND_NAME = { cast: 'character', places: 'place', objects: 'object' }
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/** A bible as clean, short lists with no name used twice, and at most `most` things in it. Null when it is empty. */
export function cleanBible(raw, most = 14) {
  if (!raw || typeof raw !== 'object') return null
  const seen = new Set()
  const list = (xs, n) => (Array.isArray(xs) ? xs : []).map((x) => ({
    name: clip(x?.name, 50),
    look: clip(x?.look, 420).replace(/[.\s]+$/, ''),
    ...(/^https:\/\//.test(String(x?.url || '')) ? { url: String(x.url).slice(0, 600) } : {}),
  })).filter((x) => x.name && x.look && !seen.has(x.name.toLowerCase()) && seen.add(x.name.toLowerCase())).slice(0, n)
  const out = { era: clip(raw.era, 260).replace(/[.\s]+$/, ''), palette: clip(raw.palette, 200).replace(/[.\s]+$/, ''), cast: list(raw.cast, 5), places: list(raw.places, 7), objects: list(raw.objects, 5) }
  // Over the limit: the last objects go first, then places, then people, but one of each stays.
  for (const k of ['objects', 'places', 'cast']) while (out.cast.length + out.places.length + out.objects.length > most && out[k].length > (k === 'objects' ? 0 : 1)) out[k].pop()
  return out.cast.length + out.places.length + out.objects.length ? out : null
}

/** Everything that gets a reference picture, in the order it is drawn. */
export const bibleItems = (bible) => (bible ? KINDS.flatMap((kind) => bible[kind].map((x) => ({ ...x, kind }))) : [])

/** The reference pictures a shot is drawn from. With none of its own, it borrows the last place, for the art style. */
export function shotRefs(shot, shots, bible) {
  const items = bibleItems(bible).filter((x) => x.url)
  const find = (s) => {
    const names = [...(s.cast || []), ...(s.objects || []), s.place].filter(Boolean).map((n) => String(n).toLowerCase())
    return items.filter((x) => names.includes(x.name.toLowerCase()))
  }
  const own = find(shot)
  if (own.length) return own.slice(0, MAX_SHOT_REFS)
  for (let k = (shots || []).findIndex((s) => s.i === shot.i) - 1; k >= 0; k--) {
    const before = items.filter((x) => x.kind === 'places' && x.name.toLowerCase() === String(shots[k].place || '').toLowerCase())
    if (before.length) return before
  }
  return items.filter((x) => x.kind === 'places').slice(0, 1).concat(items.slice(0, 1)).slice(0, 1)
}

// ── Prompts ─────────────────────────────────────────────────────────────────
const PAINT = 'Finish: every picture is fully painted, like a finished frame of a big-budget animated feature. Soft painted gradients model skin, cloth, clay and wood, with rich texture; outlines are thin and partly lost in shadow, never heavy black ink lines, and never an anime, manga or comic look. Colours are deep, rich and clean, never pale, chalky, muddy or washed out, and plain walls and floors carry painted light, texture and shadow shapes. Exposure is a little low: the light source and what it touches are the brightest things, and large areas around them fall into rich, coloured shadow.'
const LIT = 'The light is strong and comes from one side: it glows and spills onto what is near it, gives faces and hands a bright side, a shadow side and a thin bright rim, and leaves the rest in deeper shadow that is still easy to read. Never flat or evenly lit. Keep the colours, line work, textures and level of finish of the art style.'
const PLAIN = 'Keep exactly to the art style: its own colours, line work, shapes, shading, textures, background and amount of detail. Show the time of day only as far as this style does. Do not make it more painted, realistic, shiny or detailed than the style is.'
const WORLD = 'The place is full of specific, lived-in detail near and far that belongs there, never a bare room or a plain backdrop, even in close-ups.'

const sentence = (t) => { const s = String(t || '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/([^.!?])$/, '$1.') : '' }
const lookOf = (s, people) => s.prompt + (people && s.who ? ', ' + s.who : '')
const finishOf = (s, people) => [s.finish, people ? s.whoFinish : ''].filter(Boolean).join(' ')
const plainText = (s, t) => (s.mono ? withoutColours(t) : t)
const eraLine = (bible) => (bible?.era ? `Everything in the picture belongs to this time and place, with nothing from any other: ${bible.era}.` : '')

/** The address of a style's example picture, for the model to see. */
export const filmStyleSample = (style) => {
  const u = styleSample(style)
  return /^https:/.test(u) ? u : 'https://www.tubeops.pro' + u
}

/**
 * One reference picture. Only these see the style's example picture: shown to the story's shots, the people in
 * it turned up in them. Drawn with light on a painted backdrop, not flat on grey, or the shots came out flat too.
 */
export function refPrompt({ item, style, bible }) {
  const s = visualStyleById(style)
  const kind = filmKind(s?.id)
  const people = item.kind === 'cast'
  const backdrop = kind === 'plain' ? 'on a plain background that suits the style' : 'in front of a dark, softly lit backdrop in the same style, lit from one side'
  const what = {
    cast: `The same character twice, side by side: full body on the left, head and shoulders on the right, ${backdrop}. ${item.look}`,
    places: `A wide view of this place with nobody in it${kind === 'plain' ? '' : ', full of specific detail near and far that belongs there'}: ${item.look}`,
    objects: `This one object alone, all of it visible, ${backdrop}. ${item.look}`,
  }[item.kind]
  return [
    `The picture given shows the ART STYLE only: match how it is made, its line work, shapes, shading, colour and finish. Never copy its people, objects, place or composition. The style in words: ${lookOf(s, people)}.`,
    kind === 'painted' ? PAINT : kind === 'lit' ? LIT : PLAIN,
    filmNote(s?.id),
    'Draw: ' + sentence(plainText(s, what)),
    item.kind === 'objects' ? '' : eraLine(bible),
    finishOf(s, people),
    'It fills the whole image with no border. No text, no labels.',
  ].filter(Boolean).join('\n')
}

/** One shot of the film. `refs` are the reference pictures sent with it, in order. */
export function shotPrompt({ shot, refs = [], style, bible, aspect = '16:9' }) {
  const s = visualStyleById(style)
  const kind = filmKind(s?.id)
  // Naming people where there are none, even to rule them out, draws one.
  const people = !!(shot.cast || []).length || !/\bnobody in it\b/i.test(shot.prompt)
  const what = shot.prompt.replace(/[,.]?\s*\b(?:with )?nobody in it\b\.?/gi, '.').replace(/\.\s*\./g, '.')
  const described = refs.map((x, k) => `image ${k + 1} is the ${KIND_NAME[x.kind]} "${x.name}" (${plainText(s, x.look)})`).join('; ')
  return [
    `Draw one shot from an animated film. The picture fills the whole image edge to edge, in a ${aspect === '9:16' ? 'tall 9:16' : 'wide 16:9'} frame, with no border, panels or frame. There are no words, letters or numbers anywhere in it, even on signs, screens, papers or things people imagine.`,
    `Art style${refs.length ? ', the same as the reference pictures' : ''}: ${lookOf(s, people)}.`,
    kind === 'painted' ? PAINT : '',
    filmNote(s.id),
    described ? `Design references: ${described}. Wherever one appears, keep its design exactly the same (${people ? 'face, hair, outfit, ' : ''}materials, shape, layout), at its natural size. There is only one of each in the film, so never draw two of the same thing. Take only the design: this shot has its own composition, angle${people ? ', acting' : ''}, time of day and light, never the pose, backdrop or light of a reference.` : '',
    people ? `Only the people this shot asks for are in it, and everyone has two arms and two hands at most.` : 'Only scenery and objects.',
    `It is ${shot.time || 'bright day'}. ${kind === 'plain' ? PLAIN : 'Light it by that time of day and by the light in the shot: morning and day are clear daylight, and only evening and night are dark. ' + LIT}`,
    kind === 'plain' ? '' : WORLD,
    eraLine(bible),
    'The shot: ' + sentence(plainText(s, what)),
    finishOf(s, people),
  ].filter(Boolean).join('\n')
}

export const SHOT_TIMES = ['early morning', 'bright day', 'evening', 'deep night']
const CAMERA = { 'push in': 'The camera slowly pushes in.', 'pull back': 'The camera slowly pulls back.', 'drift left': 'The camera drifts slowly to the left.', 'drift right': 'The camera drifts slowly to the right.', rise: 'The camera slowly rises.', still: 'The camera holds still.' }
export const SHOT_CAMERAS = Object.keys(CAMERA)

/** How a shot moves, for the animation model. */
export function shotMotionPrompt({ shot, style }) {
  return sceneMotionPrompt({ scene: shot.prompt, motion: shot.motion, camera: CAMERA[shot.camera] || CAMERA.still, style, time: shot.time })
}

/** What to send for one picture of the film: a reference (`item`) or a shot (`shot`). */
export function filmPictureRequest({ item, shot, shots, bible, style, aspect = '16:9' }) {
  const refs = shot ? shotRefs(shot, shots, bible) : []
  return {
    prompt: shot ? shotPrompt({ shot, refs, style, bible, aspect }) : refPrompt({ item, style, bible }),
    model: FILM_IMAGE_MODEL,
    // A place is drawn in the film's shape, so its shots have the whole of it to look at.
    aspect_ratio: shot || item.kind === 'places' ? aspect : '16:9',
    quality: '1K',
    resolution: '1K',
    num_images: 1,
    scene: true,
    ...(shot ? { check: true } : {}),
    image_urls: shot ? refs.map((x) => x.url) : [filmStyleSample(style)],
  }
}

/** The planner's view of the cuts (lib/film-agent.js). */
export const cutsToPlan = (cuts) => cuts.map((c) => ({ text: c.text, seconds: +(c.end - c.start).toFixed(2), ...(c.parts ? { part: c.part, parts: c.parts } : {}) }))

/** The film's scenes, ready to be drawn and animated. `film` keeps the names each one is drawn from. */
export const filmScenes = (cuts, shots) => cuts.map((c, k) => {
  const s = shots.find((x) => x.i === c.i) || shots[k] || {}
  return {
    i: c.i, start: c.start, end: c.end, text: c.text, animate: true, prompt: s.prompt || c.text, motion: s.motion || '',
    film: { time: s.time || 'bright day', camera: s.camera || 'still', cast: s.cast || [], place: s.place || '', objects: s.objects || [] },
  }
})
/** A scene as the shot it was planned as. */
export const sceneShot = (sc) => ({ i: sc.i, prompt: sc.prompt, motion: sc.motion, ...(sc.film || {}) })
