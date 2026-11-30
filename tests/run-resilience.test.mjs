import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { advanceRun, newRun, shiftRunClocks, STAGE_DEADLINES_MS } from '../lib/video-run.js'
import { planScenes } from '../lib/visual-styles.js'

process.env.UPSTASH_REDIS_REST_URL = 'https://kv.test'
process.env.UPSTASH_REDIS_REST_TOKEN = 'kv'
process.env.TUBEOPS_SERVER_RUNS = '1'
process.env.YOUTUBE_TOKEN_SECRET ||= 'test-secret'
const { _test, handleRuns } = await import('../lib/runs-api.js')
const { encryptRecord } = await import('../lib/youtube.js')

const fails = (status, message = 'no') => Object.assign(new Error(message), status ? { status } : {})
const scenesFor = (n, extra = {}) => planScenes({ text: 'word '.repeat(n * 12), duration: n * 4, pace: 'normal', mode: 'cinematic' })
  .map((s) => ({ ...s, prompt: 'scene ' + s.i, motion: '', image: '', clip: '', job: null, tries: 0, ...extra }))
function runAt(stage, more = {}) {
  const run = newRun({ id: 'r', owner: 'u1', settings: { topic: 'Zeus', durationSeconds: 600, visual: { style: 'pencil', mode: 'cinematic' } }, now: 0 })
  return Object.assign(run, { stage, script: { title: 't', full_script: 'one two three', sections: [] }, media: { duration: 40, voiceover_url: 'https://x/v.mp3', words: [] } }, more)
}
/** A clock and a call handler; `route(path, body)` answers. */
function ioFor(route, more = {}) {
  const io = { t: 0, calls: [], now: () => io.t, sleep: async (ms) => { io.t += ms }, budgetMs: 30000, ...more }
  io.call = async (base, method, path, body) => { io.calls.push({ path, body }); io.t += 10; return route(path, body, io) }
  return io
}
const started = (io, kind) => io.calls.filter((c) => c.path === '/api/generate/image' && (c.body.kind || 'image') === kind).length

test('when the host stops a step, nothing is lost in any stage', async () => {
  const stop = () => { throw fails(508) }
  const drawing = runAt('scenes_draw', { scenes: scenesFor(30) })
  drawing.scenes.slice(0, 10).forEach((s) => { s.image = 'https://x/' + s.i })
  drawing.scenes[10].job = { statusUrl: 's', at: 0 }
  const animating = runAt('scenes_animate', { scenes: scenesFor(10, { image: 'https://x/i' }) })
  animating.scenes[0].job = { statusUrl: 's', at: 0 }
  const planning = runAt('scenes_plan')
  const joining = runAt('render', { media: { duration: 40, voiceover_url: 'https://x/1.mp3', voiceover_urls: ['https://x/1.mp3', 'https://x/2.mp3'], words: [] } })
  const captions = runAt('render')
  for (const run of [drawing, animating, planning, joining, captions]) {
    const stage = run.stage
    const before = JSON.stringify(run.scenes)
    await advanceRun(run, ioFor(stop))
    assert.equal(run.stage, stage)
    assert.equal(run.status, 'running')
    assert.equal(run.nudge, true, stage + ' is paused')
    assert.equal(JSON.stringify(run.scenes), before, stage + ' scenes untouched')
    assert.ok(!run.joinedVoiceover && !run.captionsSkipped)
  }
})

test('a bad moment while checking clips never buys them again', async () => {
  const run = runAt('scenes_animate', { scenes: scenesFor(6, { image: 'https://x/i' }) })
  let down = 8
  const io = ioFor((path) => {
    if (path === '/api/generate/image') return { statusUrl: 's', responseUrl: 'r' }
    if (down-- > 0) throw fails([503, 502, 0, 429][down % 4])
    return { done: true, urls: ['https://x/c.mp4'] }
  })
  for (let i = 0; i < 20 && run.stage === 'scenes_animate'; i++) await advanceRun(run, io)
  assert.equal(run.stage, 'compose')
  assert.equal(started(io, 'video'), 6)
  assert.ok(run.scenes.every((s) => s.clip))
})

test('a clip fal is slow to make is waited for, one it fails is made again, and one it never finishes stays still', async () => {
  const slow = runAt('scenes_animate', { scenes: scenesFor(1, { image: 'https://x/i' }) })
  const a = ioFor((path, body, io) => (path === '/api/generate/image' ? { statusUrl: 's' } : io.t > 15 * 60000 ? { done: true, urls: ['https://x/c.mp4'] } : { done: false }))
  for (let i = 0; i < 100 && slow.stage === 'scenes_animate'; i++) await advanceRun(slow, a)
  assert.equal(started(a, 'video'), 1)
  assert.equal(slow.scenes[0].clip, 'https://x/c.mp4')

  const failed = runAt('scenes_animate', { scenes: scenesFor(1, { image: 'https://x/i' }) })
  let first = true
  const b = ioFor((path) => { if (path === '/api/generate/image') return { statusUrl: 's' }; if (first) { first = false; throw fails(422) } return { done: true, urls: ['https://x/c.mp4'] } })
  for (let i = 0; i < 10 && failed.stage === 'scenes_animate'; i++) await advanceRun(failed, b)
  assert.equal(started(b, 'video'), 2)

  const never = runAt('scenes_animate', { scenes: scenesFor(1, { image: 'https://x/i' }) })
  const c = ioFor((path) => (path === '/api/generate/image' ? { statusUrl: 's' } : { done: false }))
  for (let i = 0; i < 200 && never.stage === 'scenes_animate'; i++) await advanceRun(never, c)
  assert.equal(never.stage, 'compose')
  assert.equal(started(c, 'video'), 1)
  assert.equal(never.scenes[0].clip, '')
})

test('a busy server pauses new scenes without using up their tries, but not forever', async () => {
  const run = runAt('scenes_draw', { scenes: scenesFor(12) })
  let down = 30
  const io = ioFor((path) => { if (path !== '/api/generate/image') return { done: true, urls: ['https://x/i.jpg'] }; if (down-- > 0) throw fails(503); return { statusUrl: 's' } })
  for (let i = 0; i < 50 && run.stage === 'scenes_draw'; i++) await advanceRun(run, io)
  assert.equal(run.stage, 'scenes_animate')
  assert.ok(run.scenes.every((s) => s.image && s.animate))
  const gone = runAt('scenes_draw', { scenes: scenesFor(4) })
  const dead = ioFor(() => { throw fails(503) })
  for (let i = 0; i < 500 && gone.status === 'running'; i++) await advanceRun(gone, dead)
  assert.equal(gone.status, 'error')
})

test('running out of credits while drawing keeps what was drawn and collects what is being drawn', async () => {
  const run = runAt('scenes_draw', { scenes: scenesFor(20) })
  let n = 0
  const io = ioFor((path) => { if (path !== '/api/generate/image') return { done: true, urls: ['https://x/' + Math.random()] }; if (++n > 12) throw fails(402, 'You need more credits.'); return { statusUrl: 's' } })
  for (let i = 0; i < 20 && run.stage === 'scenes_draw'; i++) await advanceRun(run, io)
  assert.equal(run.status, 'running')
  assert.equal(new Set(run.scenes.map((s) => s.image)).size, 12)
  assert.ok(run.scenes.every((s) => s.image))
  assert.equal(n, 13, 'stopped asking')
  const none = runAt('scenes_draw', { scenes: scenesFor(5) })
  for (let i = 0; i < 5 && none.status === 'running'; i++) await advanceRun(none, ioFor(() => { throw fails(402, 'You need more credits.') }))
  assert.match(none.error, /more credits/)
})

test('an outage during the narration or render is waited out, within the deadline', async () => {
  for (const [stage, more] of [['media', { mediaChunks: [{ full_script: 'a' }], mediaIdx: 0, mediaJobs: [], mediaJobId: 'm1', lengthened: true }], ['render', { renderJobId: 'r1' }]]) {
    const run = runAt(stage, more)
    const io = ioFor((path, body, x) => { if (x.t < 90000) throw fails([500, 502, 0, 429][Math.floor(x.t / 7000) % 4]); return { status: 'completed', duration: 600, voiceover_url: 'https://x/v.mp3' } })
    for (let i = 0; i < 30 && run.stage === stage; i++) await advanceRun(run, io)
    assert.equal(run.status, 'running', stage + ': ' + run.error)
    assert.notEqual(run.stage, stage)
    const dead = runAt(stage, more)
    const off = ioFor(() => { throw fails(502) })
    for (let i = 0; i < 1000 && dead.status === 'running'; i++) await advanceRun(dead, off)
    assert.equal(dead.status, 'error')
    assert.ok(off.t <= STAGE_DEADLINES_MS[stage] + 60000)
    // A job that is really gone stops straight away.
    const gone = runAt(stage, more)
    await advanceRun(gone, ioFor(() => { throw fails(404, 'No such job') }))
    assert.equal(gone.status, 'error')
  }
})

test('the render job is saved before it is waited on, and joining and captions each get their own step', async () => {
  const run = runAt('render', { media: { duration: 600, voiceover_url: 'https://x/1.mp3', voiceover_urls: ['https://x/1.mp3', 'https://x/2.mp3'], words: [] } })
  const io = ioFor((path, body, x) => {
    if (path === '/api/media/concat') { x.t += 110000; return { url: 'https://x/all.mp3' } }
    if (path === '/api/transcribe') return { id: 't1' }
    if (path.startsWith('/api/transcribe/')) { assert.ok(run.joinedVoiceover); return { status: 'completed', words: [{ text: 'one', start: 0, end: 1 }] } }
    if (path === '/api/faceless/render') return { jobId: 'r1' }
    return x.t < 700000 ? { status: 'processing' } : { status: 'completed' }
  }, { budgetMs: 200000 })
  const longest = []
  let saved = run
  for (let i = 0; i < 20 && run.stage === 'render'; i++) {
    const at = io.t
    await advanceRun(run, io)
    longest.push(io.t - at)
    saved = JSON.parse(JSON.stringify(run))
    if (io.calls.at(-1).path === '/api/faceless/render') assert.equal(saved.renderJobId, 'r1')
  }
  assert.equal(run.stage, 'save')
  assert.ok(Math.max(...longest) < 290000, 'no step outlasts the function')
  // Few words came back, and it still isn't transcribed twice.
  for (const p of ['/api/media/concat', '/api/transcribe', '/api/faceless/render']) assert.equal(io.calls.filter((c) => c.path === p).length, 1, p)
  assert.equal(io.calls.find((c) => c.path === '/api/transcribe').body.file_url, 'https://x/all.mp3')
})

test('a narration that will not join is tried again, and a finished video that will not save is too', async () => {
  const run = runAt('render', { media: { duration: 600, voiceover_url: 'https://x/1.mp3', voiceover_urls: ['https://x/1.mp3', 'https://x/2.mp3'], words: [] } })
  let n = 0
  const io = ioFor((path) => { if (path === '/api/media/concat') { if (++n < 3) throw fails(500); return { url: 'https://x/all.mp3' } } throw fails(404) })
  for (let i = 0; i < 3; i++) { await advanceRun(run, io); if (i < 2) assert.ok(!run.joinedVoiceover) }
  assert.equal(run.joinedVoiceover, 'https://x/all.mp3')

  const done = runAt('save', { renderJobId: 'r1' })
  let tries = 0
  const s = ioFor(() => {}, { saveRender: async () => { if (++tries < 4) throw new Error('Could not save the video to My Files.'); return 'https://x/final.mp4' } })
  for (let i = 0; i < 8 && done.status === 'running'; i++) await advanceRun(done, s)
  assert.equal(done.videoUrl, 'https://x/final.mp4')
  assert.equal(tries, 4)
})

test('waiting for a newer sign-in moves every clock', () => {
  const run = { stageClock: { at: 10 }, composeStartedAt: 20, captionJob: { at: 30 }, scenes: [{ job: { at: 40 } }, { job: null }], composePlan: { tasks: [{ job: { at: 50 } }, {}] } }
  shiftRunClocks(run, 1000)
  assert.deepEqual([run.stageClock.at, run.composeStartedAt, run.captionJob.at, run.scenes[0].job.at, run.composePlan.tasks[0].job.at], [1010, 1020, 1030, 1040, 1050])
  shiftRunClocks({}, 5)
})

// ---------------------------------------------------------------- saving and cancelling

const jwt = 'h.' + Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url') + '.s'
function world(t, { onSet = () => true, onFetch }) {
  const store = new Map()
  const real = globalThis.fetch
  const kicks = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    const ok = (x, status = 200) => new Response(JSON.stringify(x), { status })
    if (u.startsWith('https://kv.test')) {
      const [cmd, key, value, ...rest] = JSON.parse(init.body)
      if (cmd === 'GET') return ok({ result: store.get(key) ?? null })
      if (cmd === 'DEL') return ok({ result: store.delete(key) ? 1 : 0 })
      if (rest.includes('NX') && store.has(key)) return ok({ result: null })
      if (!onSet(key, value)) return ok({ error: 'down' }, 500)
      store.set(key, value)
      return ok({ result: 'OK' })
    }
    if (u.includes('op=tick')) { kicks.push(u); return ok({}) }
    if (u.endsWith('/api/user/me')) return ok({ id: 'u1' })
    return onFetch(u, init, ok)
  }
  t.after(() => { globalThis.fetch = real })
  return { store, kicks, get: (k) => JSON.parse(store.get(k)), put: (k, v) => store.set(k, JSON.stringify(v)) }
}
const stored = (more) => ({ ...runAt('scenes_draw', { scenes: scenesFor(20) }), tickKey: 'k', origin: 'https://site.test', auth: encryptRecord({ access_token: jwt }), ...more })

test('a save that fails is tried again, and a step whose work is not saved never starts the next one', async (t) => {
  let failNext = 0
  let drop = false
  const w = world(t, { onSet: (key) => !(key === _test.runKey('r') && (drop || failNext-- > 0)), onFetch: (u, init, ok) => ok(u.endsWith('image-status') ? { done: true, urls: ['https://x/i.jpg'] } : { statusUrl: 's', responseUrl: 'r' }) })
  w.put(_test.runKey('r'), stored())
  failNext = 1
  await _test.tick('r', 'k')
  assert.equal(w.get(_test.runKey('r')).scenes.filter((s) => s.image).length, 20)
  assert.equal(w.kicks.length, 1)
  w.put(_test.runKey('r'), stored({ stage: 'save', renderJobId: '' , script: { title: 't' }, saveTries: 9 }))
  drop = true
  await _test.tick('r', 'k')
  assert.equal(w.kicks.length, 1, 'no new step')
})

test('Cancel stops a video in the middle of a step, and stays cancelled', async (t) => {
  let starts = 0
  let cancelled = false
  const w = world(t, {
    onFetch: async (u, init, ok) => {
      if (u.endsWith('/api/generate/image')) {
        starts++
        if (starts === 3 && !cancelled) {
          cancelled = true
          const res = { setHeader() {}, end() {} }
          await handleRuns({ method: 'POST', url: '/api/youtube/runs?op=cancel&id=r', body: {}, headers: { authorization: 'Bearer ' + jwt, host: 'site.test' } }, res, ['r', 'cancel'])
          assert.equal(w.get(_test.runKey('r')).status, 'cancelled')
        }
        return ok({ statusUrl: 's', responseUrl: 'r' })
      }
      return ok({ done: false })
    },
  })
  w.put(_test.runKey('r'), stored())
  await _test.tick('r', 'k')
  assert.equal(w.get(_test.runKey('r')).status, 'cancelled')
  assert.equal(starts, 8, 'only the batch already being sent')
  assert.equal(w.kicks.length, 0)
  // Even if an old copy that says "running" comes back, the next step stops.
  w.put(_test.runKey('r'), stored())
  await _test.tick('r', 'k')
  assert.equal(w.get(_test.runKey('r')).status, 'cancelled')
  assert.equal(starts, 8)
})

test('a step reads the run again once it has the lock', async (t) => {
  let swapped = false
  const w = world(t, {
    // Another step finished between this one reading the run and getting the lock.
    onSet: (key) => { if (key === 'vrun-lock:r' && !swapped) { swapped = true; w.put(_test.runKey('r'), stored({ status: 'done', stage: 'done' })) } return true },
    onFetch: () => assert.fail('nothing may be bought'),
  })
  w.put(_test.runKey('r'), stored())
  const out = await _test.tick('r', 'k')
  assert.equal(out.body.status, 'done')
  assert.equal(w.get(_test.runKey('r')).status, 'done')
  assert.ok(!w.store.has('vrun-lock:r'), 'the lock is given back')
})

test('a failed join in the browser keeps the paid scenes, and Try again only joins them', () => {
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.equal((html.match(/if \(e\?\.keepScenes\) throw e/g) || []).length, 2)
  assert.match(html, /isVoiceoverJoinError\(e\) && !force && !e\?\.keepScenes/)
  const retry = html.slice(html.indexOf('async function fvRetryJoin'), html.indexOf('/** Timeline for the render'))
  assert.match(retry, /await fvJoinScenes\(p\.job\)/)
  assert.doesNotMatch(retry, /fvApplyAiScenes|generate\./)
  const again = html.slice(html.indexOf('window.fvRetryFailed'))
  assert.ok(again.indexOf('return fvRetryJoin()') < again.indexOf("f.stage === 'script'"))
})
