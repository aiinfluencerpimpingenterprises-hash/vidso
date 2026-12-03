import test from 'node:test'
import assert from 'node:assert/strict'
import { newRun, advanceRun, publicRun, editRecord } from '../lib/video-run.js'

/** Fake services: every call answers instantly; jobs finish on the second poll. */
function fakeIo({ failRender = false, narration = [180] } = {}) {
  let mediaN = 0
  let t = 1_000_000
  const calls = []
  const polls = {}
  const words = (n) => Array.from({ length: n }, (_, i) => 'word' + i).join(' ')
  const io = {
    now: () => t,
    sleep: async (ms) => { t += ms },
    budgetMs: 60000,
    calls,
    async call(base, method, path, body) {
      calls.push(`${base} ${method} ${path}`)
      t += 50
      if (path === '/api/faceless/script') {
        return { title: 'Walking', sections: [{ id: 's1', heading: 'Start', text: 'You walk ten thousand steps. ' + words(220) }, { id: 's2', heading: 'Heart', text: words(230) }, { id: 's3', heading: 'Sleep', text: words(230) }] }
      }
      if (path === '/api/faceless/script/section') return { text: words(120) }
      if (path === '/api/youtube/titles') return { titles: [{ title: 'What 10,000 Steps Does To You' }] }
      if (path === '/api/faceless/media') return { jobId: 'm' + (++mediaN) }
      if (path.startsWith('/api/faceless/media/')) {
        polls[path] = (polls[path] || 0) + 1
        return polls[path] < 2 ? { status: 'processing', progress: 40 } : { status: 'completed', duration: narration[Math.min(narration.length, Number(path.split('/m').pop())) - 1], voiceover_url: 'https://cdn/vo.mp3', words: [{ word: 'a', start: 0, end: 0.3 }] }
      }
      if (path === '/api/youtube/scenes') return { scenes: (body.scenes || []).map((s) => ({ i: s.i, prompt: 'scene ' + s.i })) }
      if (path === '/api/generate/image') return body.kind === 'video' ? { statusUrl: 'v', responseUrl: 'v' } : { statusUrl: 's', responseUrl: 'r' }
      if (path === '/api/generate/image-status') return { done: true, urls: [body.statusUrl === 'v' ? 'https://cdn/clip.mp4' : 'https://cdn/img.png'] }
      if (path === '/api/youtube/compose') return { url: 'https://cdn/still-run.mp4' }
      if (path === '/api/faceless/render') return { jobId: 'r1' }
      if (path.startsWith('/api/faceless/render/')) {
        polls[path] = (polls[path] || 0) + 1
        if (failRender) return { status: 'error', error: 'Renderer crashed' }
        return polls[path] < 2 ? { status: 'processing', progress: 50 } : { status: 'completed', progress: 100 }
      }
      throw Object.assign(new Error('unexpected ' + path), { status: 500 })
    },
    async saveRender(jobId, title) { calls.push('save ' + jobId + ' ' + title); return 'https://cdn/final.mp4' },
  }
  return io
}

const SETTINGS = { topic: 'What happens if you walk 10,000 steps a day', durationId: 'long_180', durationSeconds: 180, aspect: '16:9', voiceId: 'v1', visual: { style: 'cartoon', mode: 'balanced', pace: 'normal' }, caption: { font: 'Inter' } }

test('a run goes from topic to a saved video, one bounded step at a time', async () => {
  const io = fakeIo()
  const run = newRun({ id: 'run1', owner: 'u1', settings: SETTINGS, now: io.now() })
  const seen = new Set()
  for (let i = 0; i < 60 && run.status === 'running'; i++) {
    seen.add(run.stage)
    await advanceRun(run, io)
  }
  assert.equal(run.status, 'done', run.error)
  assert.equal(run.videoUrl, 'https://cdn/final.mp4')
  for (const s of ['script', 'title', 'media', 'scenes_plan', 'scenes_draw', 'compose', 'render', 'save']) assert.ok(seen.has(s), 'visited ' + s)
  assert.equal(run.script.title, 'What 10,000 Steps Does To You')
  assert.ok(run.scenes.length > 0 && run.scenes.every((s) => s.image))
  assert.ok(run.media.timeline.length > 0)
  assert.ok(io.calls.some((c) => c.startsWith('save r1')))
  const pub = publicRun(run)
  assert.equal(pub.videoUrl, 'https://cdn/final.mp4')
  assert.equal(pub.crew.editor.state, 'done')
  assert.ok(pub.log.some((e) => e.agent === 'title' && /Picked/.test(e.text)))
})

test('a failing step stops the run with a message for the chat', async () => {
  const io = fakeIo({ failRender: true })
  const run = newRun({ id: 'run2', settings: { ...SETTINGS, visual: { style: '' } }, now: io.now() })
  for (let i = 0; i < 40 && run.status === 'running'; i++) await advanceRun(run, io)
  assert.equal(run.status, 'error')
  assert.match(run.error, /Renderer crashed/)
  assert.equal(run.crew.editor.state, 'stuck')
})

test('no topic means no run', async () => {
  const io = fakeIo()
  const run = newRun({ id: 'run3', settings: { ...SETTINGS, topic: '' }, now: io.now() })
  await advanceRun(run, io)
  assert.equal(run.status, 'error')
})

test('a narration that comes out short gets a longer script and is recorded again', async () => {
  const io = fakeIo({ narration: [80, 180] })
  const run = newRun({ id: 'run4', settings: SETTINGS, now: io.now() })
  const before = []
  for (let i = 0; i < 80 && run.status === 'running'; i++) {
    if (run.stage === 'media' && !run.lengthened) before.push(run.script && run.script.sections.map((x) => x.text).join(' ').split(/\s+/).length)
    await advanceRun(run, io)
  }
  assert.equal(run.status, 'done', run.error)
  assert.equal(io.calls.filter((c) => c === 'gate POST /api/faceless/media').length, 2)
  assert.equal(run.media.duration, 180)
  assert.ok(run.settings.wpm !== 165, 'sized with the pace the voice really read at')
  assert.ok(run.log.some((e) => /getting longer/.test(e.text)))
})

test('a short narration is only re-recorded once', async () => {
  const io = fakeIo({ narration: [80, 80] })
  const run = newRun({ id: 'run5', settings: SETTINGS, now: io.now() })
  for (let i = 0; i < 80 && run.status === 'running'; i++) await advanceRun(run, io)
  assert.equal(run.status, 'done', run.error)
  assert.equal(io.calls.filter((c) => c === 'gate POST /api/faceless/media').length, 2)
})

test('a re-recorded narration names the short recording so its credits go back', async () => {
  const bodies = []
  const io = fakeIo({ narration: [80, 180] })
  const call = io.call.bind(io)
  io.call = async (base, method, path, body) => { if (path === '/api/faceless/media') bodies.push(body); return call(base, method, path, body) }
  const run = newRun({ id: 'run6', settings: SETTINGS, now: io.now() })
  for (let i = 0; i < 80 && run.status === 'running'; i++) await advanceRun(run, io)
  assert.equal(run.status, 'done', run.error)
  assert.equal(bodies.length, 2)
  assert.equal(bodies[0].replaces, undefined)
  assert.deepEqual(bodies[1].replaces, ['m1'])
})

test('a 508 from the host pauses the run instead of failing it', async () => {
  const { advanceRun: adv, newRun: nr } = await import('../lib/video-run.js')
  const run = nr({ id: 'r508', owner: 'u', settings: { topic: 'A topic long enough', durationId: 'long_180', durationSeconds: 180 }, now: 0 })
  const io = { now: () => 1000, sleep: async () => {}, budgetMs: 1000, async call() { throw Object.assign(new Error('Request failed (508)'), { status: 508 }) } }
  const stage = run.stage
  await adv(run, io)
  assert.equal(run.status, 'running')
  assert.equal(run.stage, stage)
  assert.equal(run.nudge, true)
  assert.equal(run.loopBreaks, 1)
  // It can't wait forever: after many in a row the run fails with a message that says what to do.
  run.loopBreaks = 25
  await adv(run, io)
  assert.equal(run.status, 'error')
  assert.match(run.error, /Try again/)
})

test('a Still video never asks for a moving scene, and an Animated one moves every scene', async () => {
  for (const [mode, share] of [['cheapest', 0], ['cinematic', 1]]) {
    const io = fakeIo()
    const call = io.call
    let moving = 0
    io.call = (base, method, path, body, o) => { if (path === '/api/generate/image' && body.kind === 'video') moving++; return call(base, method, path, body, o) }
    const run = newRun({ id: 'run-' + mode, owner: 'u1', settings: { ...SETTINGS, visual: { ...SETTINGS.visual, mode } }, now: io.now() })
    const seen = new Set()
    for (let i = 0; i < 200 && run.status === 'running'; i++) { seen.add(run.stage); await advanceRun(run, io) }
    assert.equal(run.status, 'done', run.error)
    assert.equal(moving, run.scenes.length * share)
    assert.equal(seen.has('scenes_animate'), share === 1)
    assert.equal(run.scenes.filter((s) => s.clip).length, moving)
  }
})

test('a finished server video opens in the editor: its scenes, narration and script, without server-only fields', () => {
  const run = newRun({ id: 'abc', owner: 'u', settings: { topic: 'Apollo 1', aspect: '16:9', voiceId: 'v1', visual: { style: 'doc_footage' }, music: { url: 'https://x/m.mp3', volume: 0.2 } } })
  assert.equal(editRecord(run), null) // not finished
  Object.assign(run, {
    status: 'done', videoUrl: 'https://x/v.mp4',
    script: { title: 'Why the hatch opened inward', sections: [{ heading: 'A', text: 'One.' }] },
    media: { voiceover_url: 'https://x/a.mp3', duration: 30, words: [{ w: 'One', s: 0, e: 0.4 }], timeline: [{ i: 0 }] },
    scenes: [{ i: 0, start: 0, end: 6, text: 'One.', image: 'https://x/1.jpg', clip: '', credit: 'NASA', job: { id: 'j' }, tries: 2, footageKey: 'k' }],
  })
  const r = editRecord(run)
  assert.equal(r.id, 'run-abc')
  assert.equal(r.renderUrl, 'https://x/v.mp4')
  assert.equal(r.media.voiceover_url, 'https://x/a.mp3')
  assert.equal(r.media.words.length, 1)
  assert.equal(r.project.style, 'doc_footage')
  assert.equal(r.project.scenes[0].credit, 'NASA')
  assert.equal(r.project.scenes[0].job, undefined)
  assert.equal(r.project.scenes[0].tries, undefined)
  assert.equal(r.preview.musicUrl, 'https://x/m.mp3')
  assert.equal(r.script.sections[0].id, 's0')
  // The browser hears which pictures are real archive pictures (for the documentary thumbnail).
  assert.deepEqual(publicRun(run).scenes.real, ['https://x/1.jpg'])
})
