import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'

for (const k of Object.keys(process.env)) if (/^(KV_|UPSTASH_|SUPABASE_)/.test(k)) delete process.env[k]
process.env.FAL_KEY = 'test-key'
const { default: start } = await import('../api/generate/image.js')
const { default: status } = await import('../api/generate/image-status.js')
const { UPSCALE_WAIT_MS, _resetUpscalesForTests, upscaleClip, upscaleInput } = await import('../lib/clip-upscale.js')
const { _resetFalRefundsForTests, falJobHandle } = await import('../api/_lib/fal-job.js')
const store = await import('../lib/usage-store.js')

const Q = 'https://queue.fal.run/minimax/h3-max-turbo/requests/'
let n = 0

/** fal and Railway, faked. `up` is how the upscale answers: 'run', 'done', 'fail' or 'refuse'. */
function world({ up = 'done' } = {}) {
  _resetUpscalesForTests(); _resetFalRefundsForTests(); store._resetStoreForTests?.()
  const w = { up, upscales: [], clips: 0, users: {} }
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s })
  w.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('/api/user/me')) return json(w.users[String(init.headers.Authorization).slice(7)])
    if (u.includes('bytedance-upscaler')) {
      if (init.method === 'POST') { w.upscales.push(JSON.parse(init.body)); return w.up === 'refuse' ? json({ detail: 'no' }, 500) : json({ request_id: 'upscale-' + w.upscales.length }) }
      if (u.endsWith('/status')) return json(w.up === 'run' ? { status: 'IN_PROGRESS' } : w.up === 'fail' ? { status: 'COMPLETED', error: 'bad' } : { status: 'COMPLETED' })
      return json({ video: { url: 'https://fal.media/clip-1080.mp4' } })
    }
    if (init.method === 'POST') { const id = 'cliprequest' + ++w.clips + n++; return json({ request_id: id, status_url: Q + id + '/status', response_url: Q + id }) }
    return u.endsWith('/status') ? json({ status: 'COMPLETED' }) : json({ video: { url: 'https://fal.media/clip-768.mp4' } })
  }
  return w
}

async function call(w, handler, user, body) {
  const token = 'tok-' + user.id + '-' + n++
  w.users[token] = user
  const real = globalThis.fetch
  globalThis.fetch = w.fetch
  const out = {}
  const res = { statusCode: 200, setHeader() {}, getHeader() {}, end(b) { out.status = this.statusCode; out.body = b ? JSON.parse(b) : {} } }
  const req = Object.assign(Readable.from([JSON.stringify(body)]), { method: 'POST', url: '/', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body })
  try { await handler(req, res) } finally { globalThis.fetch = real }
  return out
}
const member = (id) => ({ id, email: id + '@example.test', plan: 'pro', plan_status: 'active', created_at: new Date().toISOString() })
const CLIP = { kind: 'video', model: 'h3-max-turbo', prompt: 'x', duration: 4, image_urls: ['https://x/a.jpg'], scene: true }
const jobOf = (s) => ({ statusUrl: s.statusUrl, responseUrl: s.responseUrl, handle: s.handle })
const used = async (user) => (await store.hydrateUsage({ ...user })).studio_credits_used

test('a scene clip costs 8 credits and comes back in 1080p', async () => {
  const w = world({ up: 'run' }); const me = member('u-ok')
  const s = (await call(w, start, me, CLIP)).body
  assert.equal(s.creditsCharged, 8)
  assert.deepEqual((await call(w, status, me, jobOf(s))).body, { done: false, upscaling: true })
  assert.deepEqual((await call(w, status, me, jobOf(s))).body, { done: false, upscaling: true })
  w.up = 'done'
  for (let i = 0; i < 3; i++) assert.deepEqual((await call(w, status, me, jobOf(s))).body.urls, ['https://fal.media/clip-1080.mp4'])
  assert.equal(w.upscales.length, 1)
  assert.deepEqual(w.upscales[0], upscaleInput('https://fal.media/clip-768.mp4'))
  assert.equal(await used(me), 8)
})

test('many checks at once still start one upscale', async () => {
  const w = world({ up: 'run' })
  const out = await Promise.all(Array.from({ length: 25 }, () => upscaleClip({ rid: 'same-clip', url: 'https://fal.media/a.mp4', falKey: 'k', fetchImpl: w.fetch })))
  assert.equal(w.upscales.length, 1)
  assert.ok(out.every((o) => o.pending))
})

test('only our sealed handle, for its own clip and its own owner, gets an upscale', async () => {
  const w = world(); const me = member('u-own'); const other = member('u-other')
  const a = (await call(w, start, me, CLIP)).body
  const b = (await call(w, start, me, CLIP)).body
  const plain = (await call(w, start, me, { ...CLIP, scene: false })).body
  assert.equal(plain.creditsCharged, 7)
  const tries = [
    [me, { ...jobOf(a), handle: '' }],
    [me, { ...jobOf(a), handle: 'made-up' }],
    [me, { ...jobOf(a), handle: a.handle.slice(0, -2) + 'AA' }],
    [other, jobOf(a)],
    [me, { ...jobOf(a), handle: b.handle }],
    [me, { ...jobOf(a), responseUrl: b.responseUrl }], // someone else's video with a paid clip's status
    [me, jobOf(plain)],
    [me, { ...jobOf(a), upscale: true, up: 1, handle: falJobHandle({ user: me, requestId: 'cliprequestX' }) }],
  ]
  for (const [who, body] of tries) assert.deepEqual((await call(w, status, who, body)).body.urls, ['https://fal.media/clip-768.mp4'])
  assert.equal(w.upscales.length, 0)
})

for (const up of ['fail', 'refuse']) {
  test(`when upscaling can't be done (${up}), the 768p clip is used and its credit goes back once`, async () => {
    const w = world({ up }); const me = member('u-' + up)
    const s = (await call(w, start, me, CLIP)).body
    let out = (await call(w, status, me, jobOf(s))).body
    if (!out.done) out = (await call(w, status, me, jobOf(s))).body
    assert.deepEqual(out.urls, ['https://fal.media/clip-768.mp4'])
    assert.equal(out.refunded, 1)
    assert.equal(await used(me), 7)
    for (let i = 0; i < 4; i++) assert.equal((await call(w, status, me, jobOf(s))).body.refunded, undefined)
    assert.equal(await used(me), 7)
    assert.equal(w.upscales.length, 1)
  })
}

test('a stuck upscale gives up, and stays given up', async () => {
  const w = world({ up: 'run' })
  const ask = (now) => upscaleClip({ rid: 'stuck', url: 'https://fal.media/a.mp4', falKey: 'k', now, fetchImpl: w.fetch })
  assert.deepEqual(await ask(1000), { pending: true })
  assert.deepEqual(await ask(1000 + UPSCALE_WAIT_MS), { pending: true })
  assert.deepEqual(await ask(1001 + UPSCALE_WAIT_MS), { failed: true })
  w.up = 'done'
  assert.deepEqual(await ask(2000 + UPSCALE_WAIT_MS), { failed: true })
  assert.equal(w.upscales.length, 1)
  assert.ok(UPSCALE_WAIT_MS + 3 * 60000 < 900000) // pages wait 15 minutes for a clip
})

test('a lost start or a bad moment never starts a second upscale', async () => {
  const w = world()
  const lost = async (url, init) => { if (init?.method === 'POST') { w.upscales.push(1); throw new Error('no reply') } return w.fetch(url, init) }
  assert.deepEqual(await upscaleClip({ rid: 'lost', url: 'https://x/a.mp4', falKey: 'k', fetchImpl: lost }), { failed: true })
  assert.deepEqual(await upscaleClip({ rid: 'lost', url: 'https://x/a.mp4', falKey: 'k', fetchImpl: w.fetch }), { failed: true })
  assert.equal(w.upscales.length, 1)

  w.up = 'run'
  await upscaleClip({ rid: 'busy', url: 'https://x/a.mp4', falKey: 'k', fetchImpl: w.fetch })
  assert.deepEqual(await upscaleClip({ rid: 'busy', url: 'https://x/a.mp4', falKey: 'k', fetchImpl: async () => new Response('{}', { status: 503 }) }), { pending: true })
  assert.equal(w.upscales.length, 2)
})

test('with shared storage: one start, and none at all while it is down', async () => {
  const w = world({ up: 'run' })
  const data = new Map(); let down = true
  process.env.KV_REST_API_URL = 'https://kv.test'; process.env.KV_REST_API_TOKEN = 't'
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    if (down) throw new Error('down')
    const parse = (c) => {
      const [op, key, value, ...opts] = c
      if (op === 'GET') return data.get(key) ?? null
      if (op === 'SET') { if (opts.includes('NX') && data.has(key)) return null; data.set(key, value); return 'OK' }
      return null
    }
    const body = JSON.parse(init.body)
    return new Response(JSON.stringify(Array.isArray(body[0]) ? body.map((c) => ({ result: parse(c) })) : { result: parse(body) }))
  }
  try {
    const { kvConfigured } = await import('../lib/kv.js')
    assert.ok(kvConfigured(), 'this test needs the shared store')
    const ask = (now = Date.now()) => upscaleClip({ rid: 'kv-clip', url: 'https://x/a.mp4', falKey: 'k', now, fetchImpl: w.fetch })
    assert.deepEqual(await ask(), { pending: true })
    assert.equal(w.upscales.length, 0)
    down = false
    assert.ok((await Promise.all(Array.from({ length: 10 }, () => ask()))).every((o) => o.pending))
    assert.equal(w.upscales.length, 1)
    // Its record was lost, but the claim is still there: give up after a while, never start again.
    for (const k of [...data.keys()]) if (!k.endsWith(':start')) data.delete(k)
    assert.deepEqual(await ask(), { pending: true })
    assert.deepEqual(await ask(Date.now() + UPSCALE_WAIT_MS + 1000), { failed: true })
    assert.equal(w.upscales.length, 1)
  } finally {
    globalThis.fetch = real
    delete process.env.KV_REST_API_URL; delete process.env.KV_REST_API_TOKEN
  }
})

test('clips being upscaled leave room to make more, with a limit in all', async () => {
  const { advanceRun, newRun } = await import('../lib/video-run.js')
  let t = 0; let live = 0; let making = 0; let mostLive = 0; let mostMaking = 0; let id = 0
  const jobs = new Map()
  const run = newRun({ id: 'r-up', owner: 'u', settings: { topic: 'A topic long enough', durationId: 'long_180', durationSeconds: 180, visual: { style: 'comic', mode: 'cinematic', pace: 'normal' } }, now: 0 })
  run.stage = 'scenes_animate'
  run.scenes = Array.from({ length: 45 }, (_, i) => ({ i, start: i * 4, end: i * 4 + 4, prompt: 'p' + i, image: 'https://x/' + i + '.jpg', animate: true, tries: 0 }))
  const io = {
    now: () => t, sleep: async (ms) => { t += ms }, budgetMs: 200000,
    async call(base, method, path, body) {
      if (path === '/api/generate/image') {
        const k = 's' + id++; jobs.set(k, { at: t, up: false }); live++; making++
        mostLive = Math.max(mostLive, live); mostMaking = Math.max(mostMaking, making)
        return { statusUrl: k, responseUrl: k, handle: 'h' }
      }
      assert.equal(body.upscaling, undefined) // ours, not part of the job
      const j = jobs.get(body.statusUrl)
      if (t - j.at >= 8000 && !j.up) { j.up = true; making-- }
      if (t - j.at >= 120000) { live--; return { done: true, urls: ['https://x/' + body.statusUrl + '.mp4'] } }
      return { done: false, ...(j.up ? { upscaling: true } : {}) }
    },
  }
  for (let i = 0; i < 20 && run.stage === 'scenes_animate'; i++) await advanceRun(run, io)
  assert.equal(run.stage, 'compose', run.error)
  assert.equal(run.scenes.filter((s) => s.clip).length, 45)
  assert.equal(id, 45) // none bought twice
  assert.equal(mostMaking, 6)
  assert.equal(mostLive, 24)
  assert.ok(t < 8 * 60 * 1000, Math.round(t / 1000) + 's')
})
