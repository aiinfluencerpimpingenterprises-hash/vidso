import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sceneMotionPrompt, VISUAL_STYLES, visualStyleById } from '../lib/visual-styles.js'
import { parseMotions, parseScenes, runScenePlanner, scenePrompt } from '../lib/scene-agent.js'
import { advanceRun, newRun } from '../lib/video-run.js'
import { VOICE_GROUPS, cameraMoveFor } from '../lib/genre-kit.js'

const SCENE = 'Medium shot of one tired baker in a brown apron kneading dough by a window'

test('animating says what moves and which style, and never repeats the scene', () => {
  for (const s of VISUAL_STYLES) {
    const p = sceneMotionPrompt({ scene: SCENE, motion: 'The man presses the dough', style: s.id })
    assert.ok(p.startsWith('The man presses the dough.'), s.id)
    // A style with its own clip text (3D What-If) uses it instead of its picture text (tests/visual-styles.test.mjs).
    assert.ok(p.includes(s.clip || s.prompt), s.id + ' style')
    if (s.who && !s.clip) assert.ok(p.includes(s.who), s.id + ' who')
    if (s.finish && !s.clip) assert.ok(p.includes(s.finish), s.id + ' finish')
    if (s.whoFinish && !s.clip) assert.ok(p.includes(s.whoFinish), s.id + ' whoFinish')
    assert.doesNotMatch(p, /baker|apron|window/, s.id + ' scene left out')
    assert.ok(p.length < 2400, s.id + ' fits what is sent to the model')
  }
})

test('without a planned movement, or with nobody in the scene, the movement is general', () => {
  assert.match(sceneMotionPrompt({ scene: SCENE, style: 'clay' }), /^Small, gentle, natural movement of what is already in the picture\./)
  const empty = sceneMotionPrompt({ scene: 'Wide shot of docks and ropes in a storm, nobody in it.', motion: 'Ropes swing violently', style: 'mannequin' })
  assert.doesNotMatch(empty, /[Rr]opes/)
  const s = visualStyleById('mannequin')
  assert.ok(!empty.includes(s.who) && !empty.includes(s.whoFinish), 'no person is described')
})

test('black and white styles lose colour words, and a copied look replaces the style', () => {
  assert.doesNotMatch(sceneMotionPrompt({ scene: SCENE, motion: 'The man lifts the red scarf', style: 'pencil' }), /\bred scarf/)
  const copied = sceneMotionPrompt({ scene: SCENE, motion: 'The man waves', style: 'pencil', look: 'bold neon paper puppets' })
  assert.match(copied, /Every frame stays in this art style: bold neon paper puppets\./)
  assert.ok(!copied.includes(visualStyleById('pencil').finish))
})

test('camera-only moves keep the picture still', () => {
  const p = sceneMotionPrompt({ scene: SCENE, motion: 'The man waves', camera: '[Push in] Slow camera push-in.', still: true, style: 'comic' })
  assert.ok(p.startsWith('[Push in] Slow camera push-in. Only the camera moves'))
  assert.doesNotMatch(p, /waves/)
})

test('the planner writes a movement for each drawn scene, and stock footage has none', async () => {
  const raw = '{"scenes":[{"i":0,"prompt":"A shop","motion":" The man  nods "},{"i":1,"prompt":"A road","motion":7},{"i":9,"prompt":"x","motion":"y"}]}'
  const wanted = new Set([0, 1])
  assert.deepEqual(parseMotions(raw, wanted), { 0: 'The man nods' })
  assert.deepEqual(parseScenes(raw, wanted), { 0: 'A shop', 1: 'A road' })
  assert.deepEqual(parseMotions('not json', wanted), {})
  assert.match(scenePrompt({ scenes: [] }), /"motion"/)
  const fetchImpl = async () => new Response(JSON.stringify({ output: raw }), { status: 200 })
  const scenes = [{ i: 0, text: 'one' }, { i: 1, text: 'two' }, { i: 2, text: 'three' }]
  const out = await runScenePlanner({ scenes, falKey: 'k', fetchImpl })
  assert.equal(out[0].motion, 'The man nods')
  assert.equal(out[1].motion, undefined)
  assert.equal(out[2].motion, undefined, 'a scene the planner skipped has no movement')
  assert.ok((await runScenePlanner({ scenes, stock: true, falKey: 'k', fetchImpl })).every((x) => x.motion === undefined))
})

test('a background video animates with the movement and style, not the scene', async () => {
  const sent = []
  let now = 0
  const io = {
    now: () => now, sleep: async (ms) => { now += ms }, budgetMs: 60000,
    call: async (base, method, path, body) => { sent.push({ path, body }); return { urls: ['https://x/clip.mp4'] } },
  }
  const run = newRun({ id: 'r', settings: { topic: 't', visual: { style: 'pencil', mode: 'cinematic' } } })
  run.stage = 'scenes_animate'
  // The second scene is from a video that was already running: it has no movement saved.
  run.scenes = [{ i: 0, start: 0, end: 4, animate: true, prompt: SCENE, motion: 'The man presses the dough', image: 'https://x/a.jpg', clip: '', job: null, tries: 0 },
    { i: 1, start: 4, end: 8, animate: true, prompt: SCENE, image: 'https://x/b.jpg', clip: '', job: null, tries: 0 }]
  await advanceRun(run, io)
  const videos = sent.filter((x) => x.body?.kind === 'video')
  assert.equal(videos.length, 2)
  assert.ok(videos.every((v) => v.body.prompt.includes(visualStyleById('pencil').prompt) && !/baker|apron/.test(v.body.prompt)))
  assert.match(videos[0].body.prompt, /^The man presses the dough\./)
  assert.equal(run.stage, 'compose')
})

test('browser videos and scene edits animate the same way', () => {
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  // The full video and an edited scene: each uses the film look's movement when the video has it.
  assert.equal((html.match(/: sceneMotionPrompt\(\{/g) || []).length, 2)
  assert.equal((html.match(/\? shotMotionPrompt\(\{/g) || []).length, 2)
  for (const f of ['../dashboard/index.html', '../lib/video-run.js']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /\+ '[^']*keep the art style/i)
})

test('camera directions only say how the camera moves', () => {
  for (const key of Object.keys(VOICE_GROUPS)) assert.doesNotMatch(cameraMoveFor(key), /\b(paint(ing)?|chart|number|light|focus|characters?|subject|object|documentary|cinematic)\b/i, key)
})

test('stickman clips get cartoon acting, other styles keep the gentle rule', () => {
  const p = sceneMotionPrompt({ scene: SCENE, motion: 'The man slumps back', style: 'stickman_cartoon' })
  assert.match(p, /Animated like a 2D TV cartoon/)
  assert.doesNotMatch(sceneMotionPrompt({ scene: SCENE, motion: 'The man slumps back', style: 'pencil' }), /2D TV cartoon/)
  assert.doesNotMatch(sceneMotionPrompt({ scene: SCENE, motion: 'x', still: true, style: 'stickman_cartoon' }), /2D TV cartoon/)
  assert.match(scenePrompt({ scenes: [{ i: 0, text: 'x' }], styleName: 'Stickman cartoon' }), /whole-body cartoon action/)
  assert.match(scenePrompt({ scenes: [{ i: 0, text: 'x' }], styleName: 'Pencil sketch' }), /one small, gentle movement/)
})
