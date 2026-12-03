/**
 * Directs a film-look video (lib/film.js), in three steps so a long one can be saved between them:
 * 'bible' (who, where and what must stay the same), 'list' (every shot in a few words, so they are planned
 * as one film) and 'shots' (each shot written out for the illustrator and the animator).
 * Server-only: needs the fal key. Everything a page sends is checked and cut to size here.
 */
import { SHOT_CAMERAS, SHOT_TIMES, bibleItems, cleanBible, filmKind, filmNote, filmRefCount } from './film.js'
import { MAX_SCENES, visualStyleById } from './visual-styles.js'
import { callLlm } from './claude.js'

const MODELS = ['anthropic/claude-sonnet-4.5', 'google/gemini-2.5-pro']
const TIMEOUT_MS = 75000
const LIST_BATCH = 30
const SHOT_BATCH = 8
/** How many shots either side of a batch it is shown. */
const NEARBY = 14

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

async function ask(prompt, read, { falKey, fetchImpl }) {
  let last = null
  for (const model of MODELS) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm', {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const data = await res.json().catch(() => ({}))
      const m = String((res.ok && data.output) || '').match(/\{[\s\S]*\}/)
      const out = m ? read(JSON.parse(m[0])) : null
      if (out) return out
      last = new Error('The film planner returned nothing usable')
    } catch (e) { last = e }
  }
  throw last
}

/** The narration's shots as a page sends them. */
export function cleanCuts(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_SCENES).map((s, i) => ({
    i,
    text: clip(s?.text, 400),
    seconds: Math.min(10, Math.max(0.5, Number(s?.seconds) || 4)),
    ...(Number(s?.parts) > 1 ? { part: Math.min(9, Math.max(1, Math.round(Number(s.part)) || 1)), parts: Math.min(9, Math.round(Number(s.parts))) } : {}),
  }))
}

const styleNote = (style) => {
  const note = [visualStyleById(style)?.plan, filmNote(style)].filter(Boolean).join(' ')
  return note ? 'About the art style (it is added later, do not describe it). Everything you plan must suit it: ' + note : ''
}
const worldText = (bible) => ['cast', 'places', 'objects'].filter((k) => bible[k].length)
  .map((k) => k.toUpperCase() + '\n' + bible[k].map((x) => `- ${x.name}: ${x.look}`).join('\n')).join('\n')
const cutLine = (c) => `${c.i} (${c.seconds.toFixed(1)}s): ${c.text}${c.parts ? ` [this line is shared by ${c.parts} shots, and this is number ${c.part}: show the next moment, not the same one]` : ''}`

export function filmBiblePrompt({ cuts, topic, style, character = '', most }) {
  return [
    'You are the production designer of a short animated film told by a narrator. Read the whole narration and decide what must look the same every time it is seen.',
    'Topic: ' + topic, styleNote(style),
    character ? `The main character is already designed: ${character}. Do not list them in "cast".` : '',
    'Return:',
    '- "era": 10 to 30 words naming the real time and place, then the everyday things that belong there and would be easy to get wrong (lamps, windows, clothes, tools, vehicles, devices).',
    '- "palette": under 20 words: the main warm colour and the main cool colour, and what each is used for.',
    '- "cast": every person or creature seen more than once, main one first, at most 4. "look" is 20 to 35 words: age, build, face, hair, one fixed outfit with exact colours, and one thing they always wear. For a narration about people in general, choose one ordinary person who could live through it. If it has nobody in it, leave this empty.',
    '- "places": every place the story shows, at most 6. "look" is 25 to 40 words: the layout, where the main things in it stand, and what they are made of. No time of day, no light and no people.',
    '- "objects": objects seen more than once that carry the story, at most 4, with lamps or screens that light a scene. "look" is 15 to 25 words: size next to a person, shape, material and marks.',
    `List the most important first, at most ${most} things in all. Give each a different short name. Describe only what can be seen. No real brands, no text on anything, and never the likeness of a real person: describe a look, not a celebrity.`,
    'Narration:', cuts.map((c) => (c.part > 1 ? '' : c.text)).filter(Boolean).join(' ').slice(0, 24000),
    'Return JSON only, no markdown: {"era":"","palette":"","cast":[{"name":"","look":""}],"places":[{"name":"","look":""}],"objects":[{"name":"","look":""}]}',
  ].filter(Boolean).join('\n')
}

export function filmListPrompt({ cuts, batch, topic, style, bible }) {
  const whole = batch.length === cuts.length
  return [
    'You are the director of a premium animated short film told by a narrator. Plan its shot list: one shot for each numbered line, in order. They are cut together, so each one must add something the last did not show.',
    'Topic: ' + topic, styleNote(style), bible.era ? 'Time and place: ' + bible.era : '', worldText(bible),
    '1. Do not illustrate the sentence. Choose the image a film would cut to that tells this moment without sound: evidence, an action caught halfway, a reaction, what someone sees.',
    '2. Keep the order of events true: what state every object is in (closed, broken, open), where everyone is, and the time of day. Nothing is shown before the narrator says it.',
    '3. ' + (filmKind(style) === 'plain' ? 'Vary distance, angle and subject all the time: a wide view of a place, whole figures doing something, from behind, over the shoulder, from above, a close view, an object on its own. Never the same distance and angle twice in a row. At least a third show only an object, a place, or a detail. Keep every shot simple enough to understand at once in this art style. Open each new place on a wide view of it.' : 'Vary distance, angle and subject all the time: a wide view of a place, over the shoulder, from behind, low near the floor, straight down, through a doorway, very close on eyes or hands, a detail with nobody in it, a tiny figure in a big space. Never the same distance and angle twice in a row. At most a third show a whole person, and at least a third show only hands, part of a person, or an object. Open each new place on a wide view of it.'),
    '4. Nobody stands and poses or faces the viewer. Every picture has something solid to see: never something invisible, distorted, or only a symbol. Show real moments, not diagrams, charts, maps with labels, or cutaways of the body.',
    '5. Nothing gory, and nothing unsafe for YouTube ads.',
    'The whole narration, line by line:', ...cuts.map(cutLine),
    whole ? '' : `Plan only lines ${batch[0].i} to ${batch[batch.length - 1].i}. Other directors are planning the rest from the same narration.`,
    'For each: "shot" (distance and angle), "what" (8 to 16 words: the exact moment), "state" (under 12 words: the light source, and the state of any listed object) and "time" (exactly one of ' + SHOT_TIMES.map((t) => `"${t}"`).join(', ') + '; keep it until the story moves on).',
    'Return JSON only, no markdown: {"shots":[{"i":0,"shot":"","what":"","state":"","time":""}]}',
  ].filter(Boolean).join('\n')
}

export function filmShotsPrompt({ list, batch, style, bible, aspect = '16:9' }) {
  const from = Math.max(0, batch[0].i - NEARBY)
  const to = batch[batch.length - 1].i + NEARBY
  return [
    'You are the storyboard artist of a premium animated short film. The director has planned every shot. Write the full picture and movement for the shots listed at the end, exactly as planned.',
    styleNote(style), bible.palette ? 'Palette: ' + bible.palette : '', bible.era ? 'Time and place: ' + bible.era : '', worldText(bible),
    `THE FILM${from || to < list.length - 1 ? ' AROUND THESE SHOTS' : ''}, for continuity:`,
    ...list.filter((s) => s.i >= from && s.i <= to).map((s) => `${s.i}. ${s.shot}: ${s.what} (${s.time}; ${s.state})`),
    'For each shot:',
    `- "prompt": 40 to 70 words of plain description, starting with the distance and angle, for a ${aspect === '9:16' ? 'tall, narrow 9:16 frame: stack things from top to bottom and keep what matters in the middle' : 'wide 16:9 frame'}. Catch the action halfway, when it is most alive. ${filmKind(style) === 'plain' ? 'Keep it clear and easy to read: one main subject in a specific place, in focus from front to back, with no blur, no dramatic light and nothing in front of it. Name the light only if it matters to the story.' : 'Put something close and soft at one edge and the subject off-centre, in a specific place. Name the light source, where it comes from and what it catches.'} Show a feeling in one small thing (a tight grip, a turned head, pale knuckles). For anyone or anything in the lists, use their name and the parts of their look this shot shows, at their true size. Say how many people are in it; if not even a hand shows, write "nobody in it". No text or writing, and nothing gory.`,
    '- "motion": 12 to 28 words for four seconds. The action that was caught halfway carries on to its end, clearly enough to see, and one thing in the air or the place moves too (dust, cloth, steam, leaves, hair, rain). Call people "the woman", "the man", "the figure" or "the hand". Nothing new appears, nobody enters or leaves, nothing changes shape, and only the people in the picture are mentioned. Never mention light, shadows, glow or the sky changing.',
    `- "camera": one of ${SHOT_CAMERAS.map((c) => `"${c}"`).join(', ')}. Choose what suits the shot, not the same one more than twice in a row.`,
    '- "cast", "place", "objects": the exact names from the lists of everything that can be seen, and nothing else. Use "" or [] for none.',
    'Write these shots: ' + batch.map((s) => s.i).join(', '),
    'Return JSON only, no markdown: {"shots":[{"i":0,"prompt":"","motion":"","camera":"","cast":[],"place":"","objects":[]}]}',
  ].filter(Boolean).join('\n')
}

const byIndex = (xs, wanted, read) => {
  const out = new Map()
  for (const x of Array.isArray(xs) ? xs : []) {
    const i = Number(x?.i)
    const got = wanted.has(i) && !out.has(i) ? read(x, i) : null
    if (got) out.set(i, got)
  }
  return out
}

/** A shot list as a page sends it back, or as the model wrote it. */
export function cleanList(xs, wanted) {
  return byIndex(xs, wanted, (x, i) => {
    const what = clip(x.what, 240)
    return what ? { i, shot: clip(x.shot, 120) || 'Medium view', what, state: clip(x.state, 160), time: SHOT_TIMES.includes(x.time) ? x.time : 'bright day' } : null
  })
}

function cleanShots(xs, wanted, bible) {
  const names = new Map(bibleItems(bible).map((x) => [x.name.toLowerCase(), x]))
  const known = (v, kind) => { const x = names.get(String(v || '').trim().toLowerCase()); return x?.kind === kind ? x.name : '' }
  const many = (v, kind) => [...new Set((Array.isArray(v) ? v : []).map((n) => known(n, kind)).filter(Boolean))]
  return byIndex(xs, wanted, (x, i) => {
    const prompt = clip(x.prompt, 800)
    return prompt ? {
      i, prompt, motion: clip(x.motion, 300), camera: SHOT_CAMERAS.includes(x.camera) ? x.camera : 'still',
      cast: many(x.cast, 'cast'), place: known(x.place, 'places'), objects: many(x.objects, 'objects'),
    } : null
  })
}

/** Run every batch at once, and ask once more for anything a batch left out. */
async function inBatches(items, size, run) {
  const got = new Map()
  for (let round = 0; round < 2; round++) {
    const left = items.filter((x) => !got.has(x.i))
    const batches = []
    for (let k = 0; k < left.length; k += size) batches.push(left.slice(k, k + size))
    const done = await Promise.allSettled(batches.map(run))
    for (const d of done) if (d.status === 'fulfilled') for (const [i, v] of d.value) got.set(i, v)
    if (got.size >= items.length) break
  }
  return got
}

const refuse = (message) => Object.assign(new Error(message), { status: 400 })

/** One step. Returns { bible }, { list } or { shots }. A step that mostly failed throws, so it is asked for again. */
export async function runFilmPlanner({ body = {}, falKey, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('The film planner is not configured on this deployment.')
  const io = { falKey, fetchImpl }
  const cuts = cleanCuts(body.cuts)
  const topic = clip(body.topic, 300)
  const style = visualStyleById(body.style)?.id
  const aspect = body.aspect === '9:16' ? '9:16' : '16:9'
  if (!cuts.length || cuts.every((c) => !c.text)) throw refuse('There is no narration to plan.')
  if (!style) throw refuse('Pick a visual style.')
  const seconds = cuts.reduce((sum, c) => sum + c.seconds, 0)
  const most = filmRefCount(seconds)

  if (body.step === 'bible') {
    const character = clip(body.character, 200)
    const url = /^https:\/\//.test(String(body.character_url || '')) ? String(body.character_url).slice(0, 600) : ''
    const main = character && url ? { name: 'Main character', look: character, url } : null
    const bible = await ask(filmBiblePrompt({ cuts, topic, style, character: main ? character : '', most: most - (main ? 1 : 0) }), (raw) => {
      // A saved character already has its reference picture. Nothing the model returns can bring an address of its own.
      const strip = (xs) => (Array.isArray(xs) ? xs : []).map((x) => ({ name: x?.name, look: x?.look }))
      return cleanBible({ ...raw, cast: [...(main ? [main] : []), ...strip(raw.cast)], places: strip(raw.places), objects: strip(raw.objects) }, most)
    }, io)
    return { bible }
  }

  const bible = cleanBible(body.bible, most)
  if (!bible) throw refuse('The film has no design yet.')
  const wanted = new Set(cuts.map((c) => c.i))

  if (body.step === 'list') {
    const got = await inBatches(cuts, LIST_BATCH, (batch) => ask(filmListPrompt({ cuts, batch, topic, style, bible }), (raw) => {
      const found = cleanList(raw.shots, new Set(batch.map((b) => b.i)))
      return found.size ? found : null
    }, io))
    if (got.size < cuts.length * 0.9) throw new Error('The film planner left out too many shots')
    // A line nobody planned gets a plain shot of what is said, at the time of day around it.
    let time = 'bright day'
    return { list: cuts.map((c) => {
      const s = got.get(c.i) || { i: c.i, shot: 'Medium view', what: clip(c.text, 200), state: '', time }
      time = s.time
      return s
    }) }
  }

  if (body.step === 'shots') {
    const known = cleanList(body.list, wanted)
    if (known.size !== cuts.length) throw refuse('The film has no shot list yet.')
    const list = cuts.map((c) => known.get(c.i))
    const got = await inBatches(list, SHOT_BATCH, (batch) => ask(filmShotsPrompt({ list, batch, style, bible, aspect }), (raw) => {
      const found = cleanShots(raw.shots, new Set(batch.map((b) => b.i)), bible)
      return found.size ? found : null
    }, io))
    if (got.size < cuts.length * 0.9) throw new Error('The film planner left out too many shots')
    return { shots: list.map((s) => ({
      ...(got.get(s.i) || { i: s.i, prompt: `${s.shot}. ${s.what}. ${s.state}`, motion: '', camera: 'still', cast: [], place: '', objects: [] }),
      time: s.time,
    })) }
  }
  throw refuse('Unknown step.')
}
