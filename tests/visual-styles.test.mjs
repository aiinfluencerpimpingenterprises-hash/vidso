import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { VISUAL_STYLES, STYLE_GROUPS, DEFAULT_STYLE, visualStyleById, planScenes, sceneImagePrompt, MAX_SCENES, styleSample } from '../lib/visual-styles.js'
import { normalizeProfile } from '../lib/channel-kit.js'
import { parseScenes } from '../lib/scene-agent.js'
import { routeManagerMessage as route } from '../lib/agents-chat.js'
import { mediaUrl, readState } from '../scripts/media-origin.mjs'

const words = (n) => Array.from({ length: n }, (_, i) => 'w' + i).join(' ')

test('a short list of proven faceless styles, unique ids, every group used, a real default', () => {
  assert.equal(VISUAL_STYLES.length, 25) // 14, the seven offered since 2 Dec 2026, Documentary (real footage, 3 Dec 2026) and three stickman looks (4 Dec 2026)
  assert.equal(new Set(VISUAL_STYLES.map((s) => s.id)).size, VISUAL_STYLES.length)
  for (const g of STYLE_GROUPS) assert.ok(VISUAL_STYLES.some((s) => s.group === g), g)
  assert.ok(visualStyleById(DEFAULT_STYLE))
})

test('the seven styles from 2 Dec 2026 are offered, first, and keep the rules they were tested with', async () => {
  const { NEXT_STYLES, sceneMotionPrompt, resolveStyleId, styleSample } = await import('../lib/visual-styles.js')
  const SEVEN = ['round_cartoon', 'glow_flat', 'real_3d', 'paint_cartoon', 'creepy_cartoon', 'bold_cartoon', 'marker_board']
  assert.equal(NEXT_STYLES.length, 0)
  assert.deepEqual(VISUAL_STYLES.slice(0, 7).map((s) => s.id), SEVEN)
  for (const s of VISUAL_STYLES.slice(0, 7)) {
    assert.equal(styleSample(s.id), 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/TubeOps%20new%20styles%20upload/tubeops-cloudflare-upload/site/styles/' + s.id + '.jpg', s.id)
    assert.equal(resolveStyleId(s.id), s.id)
    assert.ok(s.prompt.length > 30 && s.who, s.id)
    const withPerson = sceneImagePrompt({ scene: 'A cook lifts a pan', style: s.id })
    const empty = sceneImagePrompt({ scene: 'A quiet kitchen, with nobody in it', style: s.id })
    assert.ok(withPerson.includes(s.who), s.id)
    assert.ok(!empty.includes(s.who) && empty.includes('Only scenery and objects.'), s.id)
    const moving = sceneMotionPrompt({ scene: 'A cook lifts a pan', motion: 'The cook lifts the pan', style: s.id })
    assert.ok(moving.includes(s.clip || s.prompt), s.id)
    // Detailed face notes made a clip zoom in and lose the action: a style with its own clip text leaves them out.
    if (s.clip) for (const part of [s.prompt, s.who, s.finish, s.whoFinish]) assert.ok(!part || !moving.includes(part), s.id)
    // "Each character" drew a crowd (Dec 2026): describe one.
    assert.doesNotMatch([s.who, s.whoFinish].join(' '), /\b(each|every|all) (character|person)|\bfaces\b/i, s.id)
    // How it is drawn, never what: models draw every noun, and a name would copy someone's art.
    assert.doesNotMatch(s.prompt, /\b(people|crowd|everyone|planet|soldier|monster|kurzgesagt|oversimplified|historically|zack|paint explainer|simple history|after skool|pixar|disney)\b/i, s.id)
  }
})

test('profiles saved with stock footage move to the default AI style', () => {
  assert.equal(normalizeProfile({ visualStyle: 'stock' }).visualStyle, DEFAULT_STYLE)
  assert.equal(normalizeProfile({}).visualStyle, DEFAULT_STYLE)
  assert.equal(normalizeProfile({ visualStyle: 'collage' }).visualStyle, 'collage')
  // The looks offered until Nov 2026 move to their closest replacement.
  assert.equal(normalizeProfile({ visualStyle: 'cartoon' }).visualStyle, 'kids_book')
  assert.equal(normalizeProfile({ visualStyle: 'anamorphic' }).visualStyle, 'mannequin')
  assert.equal(normalizeProfile({ visualStyle: 'epic' }).visualStyle, 'mannequin')
  // Styles no longer offered map to the closest kept one, including older retired ids.
  assert.equal(normalizeProfile({ visualStyle: 'ghibli' }).visualStyle, 'kids_book')
  assert.equal(normalizeProfile({ visualStyle: 'shonen' }).visualStyle, 'kids_book')
  assert.equal(normalizeProfile({ visualStyle: 'golden_stick' }).visualStyle, 'stickman_cartoon')
  assert.equal(normalizeProfile({ visualStyle: 'comic' }).visualStyle, 'comic')
  assert.equal(normalizeProfile({ visualStyle: 'pop_art' }).visualStyle, 'comic')
  // Dark fantasy is a new id: channels saved as 'dark_fantasy' stay on Fairy tale and myth.
  assert.equal(visualStyleById('dark_fantasy').name, 'Fairy tale and myth')
  assert.equal(visualStyleById('grim_fantasy').name, 'Dark fantasy')
  assert.equal(normalizeProfile({ visualStyle: 'vintage_sketch' }).visualStyle, 'watercolor')
  assert.equal(normalizeProfile({ visualStyle: 'whiteboard' }).visualStyle, 'pencil')
  assert.equal(normalizeProfile({ visualStyle: 'painted' }).visualStyle, 'watercolor')
  assert.equal(normalizeProfile({ visualStyle: 'wet_plate' }).visualStyle, 'collage')
  assert.equal(normalizeProfile({ visualStyle: 'biblical' }).visualStyle, 'watercolor')
  assert.equal(normalizeProfile({ visualStyle: 'war_film' }).visualStyle, 'mannequin')
  assert.equal(normalizeProfile({ visualStyle: 'no-such-style' }).visualStyle, DEFAULT_STYLE)
})

test('every style has a prompt and a sample image', () => {
  for (const s of VISUAL_STYLES) {
    assert.ok(s.prompt.length > 30, s.id)
    // Documentary's sample is a public-domain NASA photograph until its own is made.
    if (s.footage) { assert.match(styleSample(s.id), /^https:\/\//); continue }
    assert.ok(fs.existsSync(new URL('../home/img/styles/' + s.id + '.jpg', import.meta.url)), s.id + ' sample')
  }
})

test('scenes cover the narration end to end, with no pace to pick', () => {
  const sc = planScenes({ text: words(300), duration: 120, pace: 'normal', mode: 'balanced' })
  assert.equal(sc.length, 30)
  assert.equal(sc[0].start, 0)
  assert.equal(sc.at(-1).end, 120)
  assert.ok(sc.every((x) => x.text.length))
  assert.deepEqual(sc.filter((x) => x.animate).map((x) => x.i).slice(0, 3), [0, 3, 6])
  assert.ok(planScenes({ text: words(5000), duration: 1800, pace: 'hyper' }).length <= MAX_SCENES)
  // A channel saved with the old Rapid pace gets the same scenes as everyone else.
  assert.equal(planScenes({ text: words(300), duration: 120, pace: 'rapid', mode: 'balanced' }).length, 30)
  assert.equal(planScenes({ text: words(300), duration: 120, pace: 'hyper', mode: 'balanced' }).length, 30)
  assert.ok(planScenes({ text: words(100), duration: 60, mode: 'cheapest' }).every((x) => !x.animate))
})

test('scene prompts add the style, the character and no-text rules', () => {
  const p = sceneImagePrompt({ scene: 'A man at a counter', style: 'stickman_cartoon', character: 'a bald man with glasses' })
  assert.match(p, /deadpan cartoon/)
  assert.match(p, /bald man with glasses/)
  assert.match(p, /No text/)
})

test('planner output is parsed per scene and unknown ids are dropped', () => {
  const out = parseScenes('{"scenes":[{"i":0,"prompt":"A store"},{"i":9,"prompt":"x"},{"i":1,"prompt":""}]}', new Set([0, 1]))
  assert.deepEqual(out, { 0: 'A store' })
})

test('asking about art style opens the visuals settings', () => {
  assert.equal(route('make it a stick figure video', true).type, 'visuals')
  assert.equal(route('change the art style', true).type, 'visuals')
})

test('style samples: one image per style, the same in every genre', () => {
  // Samples load from the media CDN once scripts/media-origin.mjs has pointed the site at one.
  const at = (p) => mediaUrl(p, readState().origin)
  // The Nov 2026 sample pictures are in a folder of their own, beside older ones with the same names (v=3 so the older pictures are not shown from cache).
  assert.equal(styleSample('collage'), 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/styles/collage.jpg?v=3')
  assert.equal(styleSample('collage', 'mystery'), 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/styles/collage.jpg?v=3')
  assert.equal(styleSample('whiteboard'), 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/styles/pencil.jpg?v=3')
  assert.equal(styleSample('mannequin'), 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/styles/mannequin.jpg?v=3')
})

test('failed scenes borrow from nearby drawn scenes in rotation, never one frame on repeat', async () => {
  const { fillSceneGaps } = await import('../lib/visual-styles.js')
  const { images, filled } = fillSceneGaps(['a', '', '', '', 'b', '', 'c'])
  assert.deepEqual([...filled].sort(), [1, 2, 3, 5])
  // the run of three gaps between a and b gets different pictures
  assert.equal(new Set([images[1], images[2], images[3]]).size > 1, true)
  assert.ok(images.every(Boolean))
  assert.deepEqual(fillSceneGaps(['', '']).images, ['', ''])
})

test('a style says how to draw, never what: nouns end up in every picture', () => {
  for (const s of VISUAL_STYLES) {
    const all = [s.prompt, s.who, s.finish, s.whoFinish].filter(Boolean).join(' ')
    assert.doesNotMatch(all, /\b(people|everyone|crowd|gothic|hall|castle|town|village|stars|magic|walls?|moon|moonlit|mist|smoke|panels?)\b/i, s.id)
    assert.doesNotMatch(s.prompt, /\b(face|faces|head|skin|hair|eyes|person)\b/i, s.id + ': faces belong in "who"')
  }
})

test('a scene with nobody in it never mentions a person', () => {
  for (const s of VISUAL_STYLES) {
    const p = sceneImagePrompt({ scene: 'Extreme close-up: a pile of dust on the floor. Nobody in it.', style: s.id, character: 'a bald man' })
    assert.doesNotMatch(p, /\b(nobody|figures?|clothing|face|skin|bald|puppet|reference)\b/i, s.id)
  }
  assert.match(sceneImagePrompt({ scene: 'Wide shot, nobody in it: a desert.', style: 'flat' }), /Wide shot: a desert\./)
  assert.match(sceneImagePrompt({ scene: "Close-up of hands. Nobody's face visible, one person in it.", style: 'mannequin' }), /bare and blank/)
})

test('black and white looks drop the colours a scene names, and only those', async () => {
  const { withoutColours } = await import('../lib/visual-styles.js')
  assert.equal(withoutColours('a man in a red T-shirt by a dark blue car'), 'a man in a T-shirt by a car')
  assert.equal(withoutColours('She peels an orange. Red Square, the Green family'), 'She peels an orange. Red Square, the Green family')
  assert.equal(withoutColours('an orange wall'), 'a wall')
  assert.doesNotMatch(sceneImagePrompt({ scene: 'A red coat', style: 'pencil' }), /red coat/)
  assert.match(sceneImagePrompt({ scene: 'A red coat', style: 'dark_fantasy' }), /red coat/)
})

test('every batch of scenes gets the same story bible, and planning still works without one', async () => {
  const { runScenePlanner, parseBible, scenePrompt } = await import('../lib/scene-agent.js')
  const bible = { cast: [{ name: 'Daniel', look: 'lean man, short brown hair, navy T-shirt.' }], places: [], objects: [] }
  assert.equal(parseBible(JSON.stringify(bible)).cast[0].look, 'lean man, short brown hair, navy T-shirt')
  assert.equal(parseBible('sorry'), null)
  const scenes = Array.from({ length: 40 }, (_, i) => ({ i, text: 'line ' + i }))
  const run = async (first) => {
    const sent = []
    const fetchImpl = async (_, o) => {
      const { prompt } = JSON.parse(o.body); sent.push(prompt)
      if (/Read the whole narration/.test(prompt)) return { ok: true, json: async () => ({ output: first }) }
      const ids = [...prompt.matchAll(/^(\d+): line/gm)].map((m) => Number(m[1]))
      return { ok: true, json: async () => ({ output: JSON.stringify({ scenes: ids.map((i) => ({ i, prompt: 'scene ' + i })) }) }) }
    }
    return { out: await runScenePlanner({ scenes, topic: 't', styleName: 'Mannequin', falKey: 'k', fetchImpl }), sent }
  }
  const good = await run(JSON.stringify(bible))
  assert.deepEqual(good.out.map((x) => x.prompt), scenes.map((s) => 'scene ' + s.i))
  const batches = good.sent.filter((p) => /Narration chunks/.test(p))
  assert.equal(batches.length, 3)
  for (const p of batches) { assert.match(p, /Daniel: lean man, short brown hair, navy T-shirt/); assert.doesNotMatch(p, /Invent ONE main character/); assert.match(p, /blank head/) }
  assert.match(batches[1], /just before these.*line 15/)
  const bad = await run('no json')
  assert.equal(bad.out.length, 40)
  assert.ok(bad.sent.filter((p) => /Narration chunks/.test(p)).every((p) => /Invent ONE main character/.test(p)))
  assert.doesNotMatch(scenePrompt({ scenes: [], character: 'a fox', bible: null }), /Invent ONE/)
})

test('a thumbnail is never drawn from a style example picture', () => {
  const page = fs.readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  const inputs = [...page.matchAll(/image_urls = \[([^\]]*)\]/g)].map((m) => m[1])
  assert.ok(inputs.length >= 2)
  for (const list of inputs) assert.doesNotMatch(list, /style/i)
})

test('the planner never asks for empty establishing shots, and explainer looks may show the thing itself', async () => {
  const { scenePrompt } = await import('../lib/scene-agent.js')
  const scenes = [{ i: 0, text: 'Your diaphragm pulls air in.' }]
  const what = scenePrompt({ scenes, topic: 'breathing', styleName: '3D What-If' })
  const plain = scenePrompt({ scenes, topic: 'breathing', styleName: 'Stickman cartoon' })
  for (const p of [what, plain]) {
    assert.doesNotMatch(p, /wide shot of the place with nobody in it/)
    assert.match(p, /open on a wide shot of the place with the main character in it/)
    assert.match(p, /never two in a row: an empty room is not a scene/)
    assert.match(p, /never show the same person in the same pose twice/)
  }
  // Explainer looks (teaching) show cutaways; the others keep showing people instead of diagrams.
  assert.match(what, /show the thing itself as a clean teaching model, cutaway/)
  assert.doesNotMatch(what, /not diagrams, charts, anatomy cutaways/)
  assert.match(plain, /not diagrams, charts, anatomy cutaways/)
})

test('each of the seven new looks tells the planner what it needs and what topics suit it', async () => {
  const { styleTopicsBrief, channelPrompt } = await import('../lib/channel-agent.js')
  for (const s of VISUAL_STYLES.slice(0, 7)) {
    assert.ok(s.plan && s.plan.length > 60, s.id + ' plan')
    assert.ok(s.topics && s.topics.length > 60, s.id + ' topics')
    assert.doesNotMatch(s.plan + ' ' + s.topics, /zack|kurzgesagt|historically|simple history|after skool|paint explainer|horror shorts/i, s.id)
    assert.ok(channelPrompt({ about: 'x', style: s.id }).includes(s.topics), s.id)
  }
  assert.equal(styleTopicsBrief('comic'), '') // looks without topic notes leave the prompt as it was
  assert.match(VISUAL_STYLES.find((s) => s.id === 'creepy_cartoon').topics, /never call them true/)
})

test('the seven new looks get thumbnails like their kind of channel, and a 9:16 video gets a 9:16 cover', async () => {
  const { styleThumb, thumbnailImagePrompt, thumbnailDirectorPrompt, cleanThumbText } = await import('../lib/thumbnail-agent.js')
  for (const s of VISUAL_STYLES.slice(0, 7)) assert.ok(styleThumb(s.id)?.brief?.length > 60, s.id)
  assert.equal(styleThumb('comic'), null) // the other looks keep the usual thumbnails
  const concept = { format: 'moment', subject: 'a wrinkled hand in water', text: 'PRUNE HANDS', side: 'right', background: 'a swimming pool' }
  const tall = thumbnailImagePrompt({ concept, title: 'Why do fingers wrinkle', look: 'real_3d', aspect: '9:16' })
  assert.match(tall, /^A 9:16 vertical YouTube Shorts cover, 1080x1920/)
  assert.match(tall, /Setting: a plain, bright, saturated blue studio background/) // the look's own background wins
  assert.match(tall, /No text at all/) // these covers have no headline
  const wide = thumbnailImagePrompt({ concept, title: 'Why do fingers wrinkle' })
  assert.match(wide, /^A 16:9 YouTube thumbnail, 1920x1080/)
  assert.match(wide, /heavy condensed bold sans-serif/)
  // Topic-name looks may repeat the title's words; the others still may not.
  assert.equal(cleanThumbText('Black Hole', 'What if Earth orbited a black hole', 'glow_flat'), 'BLACK HOLE')
  assert.equal(cleanThumbText('Black Hole', 'What if Earth orbited a black hole'), '')
  assert.match(thumbnailImagePrompt({ concept: { ...concept, text: 'GAS STATION' }, title: 'x', look: 'creepy_cartoon' }), /red or orange capitals/)
  assert.match(thumbnailDirectorPrompt({ title: 'x', look: 'real_3d', aspect: '9:16' }), /9:16 cover/)
})
