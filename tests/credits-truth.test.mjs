import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BACKENDS, installFakeUpstash } from './helpers/fake-upstash.mjs'

process.env.VIDSO_USAGE_FILE = '/nonexistent-dir/usage-truth.json'
process.env.VIDSO_GRANTS_FILE = '/nonexistent-dir/grants-truth.json'
process.env.FAL_KEY = 'fake'
const store = await import('../lib/usage-store.js')
const grants = await import('../lib/grants.js')
const { resolveVidsoUser, runGatedApi } = await import('../lib/gate-run.js')
const { requireUser } = await import('../api/_lib/http.js')
const { advanceRun, newRun } = await import('../lib/video-run.js')
const image = (await import('../api/generate/image.js')).default

/** A store, a Railway that may or may not know the plan, and a fal that counts what was started. */
function world(t, backend, me = {}) {
  const kv = installFakeUpstash({ backend })
  const kvFetch = globalThis.fetch
  const w = { kv, me, fal: 0 }
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    const ok = (x) => new Response(JSON.stringify(x), { status: 200 })
    if (u.endsWith('/api/user/me')) return ok({ id: 'buyer', created_at: '2026-03-05T00:00:00Z', email: 'buyer@example.com', ...w.me })
    if (u.startsWith('https://queue.fal.run')) { w.fal++; return ok({ request_id: 'req_' + w.fal + '2345678', status_url: 'https://queue.fal.run/s', response_url: 'https://queue.fal.run/r' }) }
    if (u.includes('railway.app')) return ok({ jobId: 'job_1' })
    return kvFetch(url, init)
  }
  w.cold = () => { store._resetStoreForTests(); grants._resetGrantsForTests(); globalThis.__vidsoMeCache.clear() } // another server
  t.after(() => { globalThis.fetch = kvFetch; kv.restore(); w.cold() })
  w.cold()
  return w
}
const buy = (since) => grants.saveGrant({ id: 'buyer', email: 'buyer@example.com' }, { tier: 'pro', cycle: 'monthly', planId: 'p', membershipId: 'mem_truth', source: 'webhook' }, since ? { now: since } : {})
async function animate() {
  const out = {}
  await image({ method: 'POST', headers: { authorization: 'Bearer t' }, body: { kind: 'video', model: 'h3-max-turbo', prompt: 'x', duration: 4, image_urls: ['https://x/i.jpg'], scene: true } }, { setHeader() {}, end(s) { out.body = JSON.parse(s); out.status = this.statusCode } })
  return out
}
const gate = async (method, subpath, body) => runGatedApi({ token: 't', user: await resolveVidsoUser('t'), method, subpath, body })
const narrate = () => gate('POST', 'faceless/media', { script: { full_script: 'word '.repeat(450) }, duration_seconds: 180, credits_needed: 1 })

for (const backend of BACKENDS) {
  test(`a plan bought on Whop works for scenes too, and every charge shows in the balance (${backend})`, async (t) => {
    for (const me of [{}, { plan: 'pro', plan_status: 'active' }]) {
      const w = world(t, backend, me)
      await buy()
      assert.equal((await narrate()).status, 200) // 24 credits
      for (let i = 0; i < 5; i++) {
        w.cold() // each call may land on another server
        const a = await animate()
        assert.equal(a.status, 200, a.body.error)
        assert.equal(a.body.creditsCharged, 8)
      }
      w.cold()
      const shown = (await gate('GET', 'usage')).body
      assert.equal(shown.studio_credits_used, 24 + 40)
      assert.equal(shown.studio_credits_remaining, 1000 - 64) // Pro has 1,000 a month
      const months = [...w.kv.data.keys()].filter((k) => k.includes('usage2') && k.includes(':w:'))
      assert.equal(months.length, 1, months.join(' '))
      w.kv.restore()
    }
  })

  test(`paid work never starts when its charge cannot be saved (${backend})`, async (t) => {
    const w = world(t, backend)
    await buy()
    assert.equal((await animate()).status, 200)
    w.kv.setDown(true)
    const warm = await animate()
    assert.equal(warm.status, 503)
    assert.match(warm.body.error, /Nothing was charged/)
    await assert.rejects(narrate(), (e) => e.status === 503)
    await assert.rejects(gate('GET', 'usage'), (e) => e.status === 503) // never a made-up balance
    assert.equal(w.fal, 1)
    w.kv.setDown(false)
    w.cold()
    assert.equal((await gate('GET', 'usage')).body.studio_credits_used, 8)
  })

  test(`someone who paid is told to try again, never that they have no plan (${backend})`, async (t) => {
    const w = world(t, backend)
    await buy()
    w.cold()
    w.kv.setDown(true)
    await assert.rejects(requireUser({ headers: { authorization: 'Bearer t' } }), (e) => e.status === 503)
    await assert.rejects(resolveVidsoUser('t'), (e) => e.status === 503)
    const a = await animate()
    assert.equal(a.status, 503)
    assert.doesNotMatch(a.body.error, /plan/i)
    w.kv.setDown(false)
    assert.equal((await animate()).status, 200)
  })
}

test('no plan is still no plan', async (t) => {
  const w = world(t, 'upstash')
  const a = await animate()
  assert.equal(a.status, 402)
  assert.equal(w.fal, 0)
})

test('a read that fails once is tried again; a write that got no answer is looked up, never added twice', async (t) => {
  const w = world(t, 'upstash')
  await buy()
  const real = globalThis.fetch
  let blips = 1
  globalThis.fetch = async (url, init) => { if (String(init?.body || '').includes('HGETALL') && blips-- > 0) throw new Error('blip'); return real(url, init) }
  assert.equal((await animate()).status, 200)
  // The charge is saved but the answer is lost.
  let lost = 1
  globalThis.fetch = async (url, init) => {
    const res = await real(url, init)
    if (String(init?.body || '').includes('HINCRBY') && lost-- > 0) throw new Error('timeout')
    return res
  }
  assert.equal((await animate()).status, 200)
  globalThis.fetch = real
  w.cold()
  assert.equal((await gate('GET', 'usage')).body.studio_credits_used, 16)
})

test('a background video waits out a busy store and loses no scenes', async () => {
  let t = 0
  let down = 20
  const io = { now: () => t, sleep: async (ms) => { t += ms }, budgetMs: 30000, call: async (b, m, path) => {
    if (path !== '/api/generate/image') return { done: true, urls: ['https://x/c.mp4'] }
    if (down-- > 0) throw Object.assign(new Error('TubeOps is busy right now.'), { status: 503 })
    return { statusUrl: 's' }
  } }
  const run = newRun({ id: 'r', settings: { topic: 't', visual: { style: 'pencil', mode: 'cinematic' } } })
  Object.assign(run, { stage: 'scenes_animate', scenes: Array.from({ length: 8 }, (_, i) => ({ i, start: i * 4, end: i * 4 + 4, animate: true, prompt: 'p', image: 'https://x/i.jpg', clip: '', job: null, tries: 0 })) })
  for (let i = 0; i < 20 && run.stage === 'scenes_animate'; i++) await advanceRun(run, io)
  assert.ok(run.scenes.every((s) => s.clip))
})

test('the page shows the server balance, keeps the last one when it cannot be read, and never another account\'s', async () => {
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  const src = html.slice(html.indexOf('const CREDIT_FIELDS'), html.indexOf('// ── The credits a new video will use'))
  const make = (env) => new Function('env', `let _c; with (env) { ${src.replace('let _creditsTimer = 0', '').replace('let _creditsAt = 0', '')}; return refreshCredits }`)(env)
  let drawn = 0
  let answer = async () => ({ studio_credits_used: 616, studio_credits_remaining: 1384 })
  const env = { _creditsAt: 0, currentUser: { id: 'a', studio_credits_remaining: 1791 }, uiPreviewMode: () => false, getToken: () => 't', populateUser: () => { drawn++ }, fvAgentsChanged() {}, api: { user: { credits: () => answer() } }, Date, Number }
  const refresh = make(env)
  await refresh()
  assert.equal(env.currentUser.studio_credits_remaining, 1384)
  assert.equal(drawn, 1)
  await refresh()
  assert.equal(drawn, 1, 'only drawn again when it changes')
  for (const bad of [async () => { throw new Error('503') }, async () => ({}), async () => ({ studio_credits_remaining: null })]) { answer = bad; await refresh() }
  assert.equal(env.currentUser.studio_credits_remaining, 1384)
  answer = async () => { env.currentUser = { id: 'b', studio_credits_remaining: 300 }; return { studio_credits_remaining: 5 } }
  await refresh()
  assert.equal(env.currentUser.studio_credits_remaining, 300)

  assert.match(html, /addEventListener\('tubeops:credits', refreshCreditsSoon\)/)
  assert.match(html, /out\.run\.status !== 'running' \|\| Date\.now\(\) - _creditsAt > 15000\) refreshCreditsSoon\(\)/)
  const api = readFileSync(new URL('../api.js', import.meta.url), 'utf8')
  assert.match(api, /credits: \(\) => gatedReq\('GET', '\/api\/usage'\)/)
  const re = new RegExp(api.match(/method === 'POST' && \/(.+?)\/\.test\(url\)/)[1])
  for (const u of ['https://x/api/generate/image', 'https://x/api/gate/faceless?p=media', 'https://x/rapi/api/faceless/media']) assert.ok(re.test(u), u)
  for (const u of ['https://x/api/generate/image-status', 'https://x/api/gate/faceless?p=script', 'https://x/api/generate/images']) assert.ok(!re.test(u), u)
})
