import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JOIN_FPS, MAX_PIECES, planJoin, stepJoin, timelineFromJoin } from '../lib/scene-join.js'
import { joinToolInput, runJoinTool } from '../lib/scene-agent.js'
import { planScenes } from '../lib/visual-styles.js'
import { advanceRun, newRun } from '../lib/video-run.js'

const RENDERER_LIMIT = 24 // the renderer uses this many pieces and repeats the last one
const made = (seconds, mode, pace = 'normal') => planScenes({ text: 'word '.repeat(2000), duration: seconds, pace, mode })
  .map((s) => ({ ...s, image: `https://x/${s.i}.jpg`, clip: s.animate ? `https://x/${s.i}.mp4` : '', clipSeconds: 4 }))

/** fal that answers on the second check. */
function fakeFal({ failing = () => false } = {}) {
  const jobs = new Map()
  const started = []
  return {
    started,
    call: async (body) => {
      if (!body.id) {
        started.push(body)
        if (failing(body, started)) throw Object.assign(new Error('fal said no'), { status: 422 })
        const id = 'job-' + started.length
        jobs.set(id, 0)
        return { id, ms: 1 }
      }
      jobs.set(body.id, jobs.get(body.id) + 1)
      return jobs.get(body.id) < 2 ? { pending: true } : { url: `https://out/${body.op}-${body.id}.mp4` }
    },
  }
}
async function finish(plan, call) {
  for (let i = 0; i < 400; i++) if ((await stepJoin(plan, call, i * 3000)).finished) return
  assert.fail('never finished')
}

test('every video fits in the pieces the renderer plays, and covers the whole narration', async () => {
  assert.ok(MAX_PIECES < RENDERER_LIMIT)
  for (const seconds of [45, 92, 100, 180, 214.92, 300, 510, 600, 640]) for (const mode of ['cheapest', 'balanced', 'cinematic']) for (const pace of ['normal', 'rapid']) {
    const scenes = made(seconds, mode, pace)
    const plan = planJoin(scenes)
    const name = `${seconds}s ${mode} ${pace}`
    assert.ok(plan.pieces.length <= MAX_PIECES, name + ': ' + plan.pieces.length)
    assert.equal(plan.pieces[0].start, 0, name)
    assert.equal(plan.pieces.at(-1).end, scenes.at(-1).end, name)
    plan.pieces.slice(1).forEach((p, k) => assert.equal(p.start, plan.pieces[k].end, name + ' has no gap'))
    // Every scene's picture or clip is used once, in order.
    const order = []
    const walk = (i) => { const t = plan.tasks[i]; t.from.forEach(walk); order.push(...(t.input.segments || t.input.images || (t.input.url ? [t.input] : [])).map((x) => x.url)) }
    for (const p of plan.pieces) { if (p.url) order.push(p.url); else walk(p.task) }
    assert.deepEqual(order, scenes.map((s) => s.clip || s.image), name)
  }
})

test('clips are cut to their slot in whole frames that never drift, and each piece runs a little long', () => {
  const scenes = made(600, 'cinematic')
  const plan = planJoin(scenes)
  let k = 0
  for (const p of plan.pieces) {
    const parts = plan.tasks[p.task].from.map((i) => plan.tasks[i])
    let frames = Math.round(p.start * JOIN_FPS)
    parts.forEach((t, n) => {
      const sc = scenes[k++]
      if (n === parts.length - 1) return assert.equal(t.op, 'fit', 'the last clip plays in full')
      assert.equal(t.op, 'trim')
      frames += t.input.frames
      assert.ok(Math.abs(frames / JOIN_FPS - sc.end) <= 0.5 / JOIN_FPS + 1e-9, 'scene ' + sc.i)
    })
  }
  assert.equal(k, scenes.length)
  // Stills at the end of a joined piece are held past it too.
  const mixed = made(214, 'balanced')
  const mp = planJoin(mixed)
  for (const p of mp.pieces) {
    const t = mp.tasks[p.task]
    if (t?.op !== 'join') continue
    const last = mp.tasks[t.from.at(-1)]
    if (last.from.length) {
      const total = mp.tasks[last.from[0]].input.images.reduce((n, x) => n + x.frames, 0)
      const run = mixed.filter((s) => mp.tasks[last.from[0]].input.images.some((x) => x.url === s.image))
      assert.ok(total / JOIN_FPS > run.at(-1).end - run[0].start + 0.3)
    }
  }
})

test('a short animated video and a Still video are joined as before', () => {
  const short = planJoin(made(60, 'cinematic'))
  assert.equal(short.tasks.length, 0)
  const still = planJoin(made(600, 'cheapest'))
  assert.ok(still.tasks.every((t) => t.op === 'stills'))
})

test("your own clip and a scene stretched past its clip keep their own piece, unless there are too many", () => {
  const scenes = made(214, 'cinematic')
  scenes[0].own = true
  scenes[10].end += 4
  scenes[11].start = scenes[10].end
  const plan = planJoin(scenes)
  assert.ok(plan.pieces.length <= MAX_PIECES)
  assert.ok(plan.pieces.some((p) => p.url === scenes[0].clip))
  assert.ok(plan.pieces.some((p) => p.url === scenes[10].clip))
  assert.ok(planJoin(scenes.map((s) => ({ ...s, own: true }))).pieces.length <= MAX_PIECES)
})

test('jobs start once, at most 12 at a time, and wait for what they need', async () => {
  const plan = planJoin(made(214, 'balanced'))
  const fal = fakeFal()
  let most = 0
  for (let i = 0; i < 400; i++) {
    const at = await stepJoin(plan, fal.call, i * 3000)
    most = Math.max(most, plan.tasks.filter((t) => t.job).length)
    // What a server video saves between steps.
    Object.assign(plan, JSON.parse(JSON.stringify(plan)))
    if (at.finished) break
  }
  assert.ok(most <= 12)
  assert.equal(fal.started.length, plan.tasks.length)
  for (const b of fal.started) if (b.op === 'join') assert.ok(b.urls.length > 1 && b.urls.every((u) => u.startsWith('https://out/')))
  assert.ok(timelineFromJoin(plan).every((p) => /^https:/.test(p.url) && p.clip_start === 0))
})

test('a hiccup is retried, and a clip that cannot be trimmed is used whole', async () => {
  const plan = planJoin(made(214, 'cinematic'))
  const seen = new Set()
  const fal = fakeFal({ failing: (b) => { const k = JSON.stringify(b); if (seen.has(k)) return false; seen.add(k); return true } })
  await finish(plan, fal.call)
  assert.equal(fal.started.length, plan.tasks.length * 2)

  const noTrim = planJoin(made(214, 'cinematic'))
  await finish(noTrim, fakeFal({ failing: (b) => b.op === 'trim' }).call)
  assert.ok(noTrim.tasks.filter((t) => t.op === 'trim').every((t) => t.url === noTrim.tasks[t.from[0]].url))

  await assert.rejects(finish(planJoin(made(214, 'cinematic')), fakeFal({ failing: (b) => b.op === 'join' }).call), /Joining the scenes failed: fal said no/)
  // Signed out, or the host stopping this chain: passed straight on, not used up as a try.
  for (const status of [401, 508]) {
    const p = planJoin(made(214, 'cinematic'))
    await assert.rejects(stepJoin(p, async () => { throw Object.assign(new Error('no'), { status }) }), (e) => e.status === status)
    assert.ok(p.tasks.every((t) => t.tries === 0))
  }
})

test('an outage never uses up tries or leaves a clip untrimmed', async () => {
  const plan = planJoin(made(214, 'cinematic'))
  const fal = fakeFal()
  let round = 0
  for (; round < 400; round++) {
    const down = round >= 3 && round < 60 // about three minutes
    const at = await stepJoin(plan, async (b) => { if (down) throw Object.assign(new Error('busy'), { status: round % 2 ? 503 : 0 }); return fal.call(b) }, round * 3000)
    if (at.finished) break
  }
  assert.ok(round > 60 && round < 400)
  assert.ok(plan.tasks.every((t) => t.tries === 0))
  assert.equal(fal.started.length, plan.tasks.length)
  assert.ok(plan.tasks.filter((t) => t.op === 'trim').every((t) => t.url.includes('/trim-')))
})

test('a dropped check asks again instead of starting the job twice', async () => {
  const plan = planJoin(made(100, 'cinematic'))
  const fal = fakeFal()
  const dropped = new Set()
  await finish(plan, async (b) => {
    if (b.id && !dropped.has(b.id) && dropped.add(b.id)) throw Object.assign(new Error('gateway'), { status: 502 })
    return fal.call(b)
  })
  assert.equal(fal.started.length, plan.tasks.length)
})

test('fal is asked for exact sizes, and only for sensible work', async () => {
  const u = 'https://x/a.mp4'
  assert.deepEqual(joinToolInput('trim', { url: u, frames: 95 }), { video_url: u, start_time: 0, end_time: 95 / 24 })
  assert.deepEqual(joinToolInput('fit', { url: u, aspect: '9:16' }), { video_url: u, width: 1080, height: 1920, mode: 'crop' })
  assert.deepEqual(joinToolInput('join', { urls: [u, u], aspect: '16:9' }), { video_urls: [u, u], target_fps: 24, resolution: { width: 1920, height: 1080 } })
  assert.equal(joinToolInput('join', { urls: [u, 'http://x/b.mp4'] }), null, 'a missing part would shift the rest')
  assert.equal(joinToolInput('fit', { url: 'file:///etc/passwd' }), null)
  const sent = []
  const fetchImpl = async (url, init) => { sent.push(url); return new Response(JSON.stringify(init?.method ? { request_id: 'abcdefgh1' } : url.endsWith('/status') ? { status: 'COMPLETED' } : { video: { url: 'https://out/v.mp4' } })) }
  assert.deepEqual(await runJoinTool({ op: 'trim', body: { url: u, frames: 10 }, falKey: 'k', fetchImpl }), { id: 'abcdefgh1' })
  assert.equal((await runJoinTool({ op: 'trim', id: 'abcdefgh1', falKey: 'k', fetchImpl })).url, 'https://out/v.mp4')
  assert.deepEqual(sent, ['https://queue.fal.run/fal-ai/workflow-utilities/trim-video', 'https://queue.fal.run/fal-ai/workflow-utilities/requests/abcdefgh1/status', 'https://queue.fal.run/fal-ai/workflow-utilities/requests/abcdefgh1'])
  for (const op of ['nope', 'constructor', undefined]) await assert.rejects(runJoinTool({ op, body: {}, falKey: 'k', fetchImpl }), (e) => e.terminal === true)
})

test('a background video longer than 24 scenes reaches the render with every scene', async () => {
  const fal = fakeFal()
  let t = 0
  const io = { now: () => t, sleep: async (ms) => { t += ms }, budgetMs: 8000, call: async (base, method, path, body) => { assert.equal(path, '/api/youtube/compose'); return fal.call(body) } }
  const run = newRun({ id: 'zeus', settings: { topic: 'Zeus', visual: { style: 'grim_fantasy', mode: 'cinematic' } } })
  run.stage = 'compose'
  run.media = { duration: 214.92 }
  run.scenes = made(214.92, 'cinematic')
  run.composePlan = [{ kind: 'clip' }] // saved by the older version
  let steps = 0
  while (run.stage === 'compose' && run.status === 'running' && steps++ < 100) { await advanceRun(run, io); Object.assign(run, JSON.parse(JSON.stringify(run))) }
  assert.equal(run.stage, 'render', run.error)
  assert.ok(steps > 1, 'carried on across steps')
  assert.ok(run.scenes.length > RENDERER_LIMIT && run.timeline.length <= MAX_PIECES)
  assert.equal(run.timeline.at(-1).end, 214.92)
})

test('browser videos and editor exports use the same join', () => {
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.equal((html.match(/await fvTimelineFromScenes\(/g) || []).length, 2)
  assert.match(html.slice(html.indexOf('async function fvTimelineFromScenes')), /planJoin\(proj\.scenes/)
  assert.doesNotMatch(html, /composeScenes\(/)
})
