import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isInvalidRefreshError } from '../lib/session-store.js'
import { newRun } from '../lib/video-run.js'
import { handleSignOut } from '../api/_lib/password-reset.js'

process.env.UPSTASH_REDIS_REST_URL = 'https://kv.test'
process.env.UPSTASH_REDIS_REST_TOKEN = 'kv'
process.env.TUBEOPS_SERVER_RUNS = '1'
process.env.YOUTUBE_TOKEN_SECRET ||= 'test-secret'
const { _test, handleRuns, tokenTooShort } = await import('../lib/runs-api.js')
const { encryptRecord, decryptRecord } = await import('../lib/youtube.js')

const jwt = (mins, tag = '') => 'h.' + Buffer.from(JSON.stringify({ tag, exp: Math.floor(Date.now() / 1000) + mins * 60 })).toString('base64url') + '.s'
const ok = (body, status = 200) => new Response(JSON.stringify(body), { status })

function fakeWorld(t) {
  const store = new Map()
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.startsWith('https://kv.test')) {
      const [cmd, key, value, ...rest] = JSON.parse(init.body)
      if (cmd === 'GET') return ok({ result: store.get(key) ?? null })
      if (cmd === 'DEL') return ok({ result: store.delete(key) ? 1 : 0 })
      if (cmd === 'SET') {
        if ([value, ...rest].includes('NX') && store.has(key)) return ok({ result: null })
        store.set(key, value)
        return ok({ result: 'OK' })
      }
      return ok({ result: null })
    }
    calls.push({ url: u, init })
    if (u.endsWith('/api/user/me')) return ok({ id: 'u1' })
    return ok({ error: 'stop here' }, 400)
  }
  t.after(() => { globalThis.fetch = real })
  return { store, calls, get: (k) => JSON.parse(store.get(k)), put: (k, v) => store.set(k, JSON.stringify(v)) }
}
async function call(method, url, token, parts, body = {}) {
  const out = { headers: {} }
  const res = { setHeader() {}, end(s) { out.json = JSON.parse(s); out.status = this.statusCode } }
  await handleRuns({ method, url, body, headers: { authorization: 'Bearer ' + token, host: 'site.test' } }, res, parts)
  return out
}

test('starting a video never stores or uses the browser refresh token', async (t) => {
  const w = fakeWorld(t)
  const out = await call('POST', '/api/youtube/runs?op=start', jwt(60), [], { settings: { topic: 'x' }, refresh_token: 'browser-refresh' })
  assert.equal(out.status, 201)
  const rec = decryptRecord(w.get(_test.runKey(out.json.run.id)).auth)
  assert.deepEqual(Object.keys(rec), ['access_token'])
  await _test.tick(out.json.run.id, w.get(_test.runKey(out.json.run.id)).tickKey)
  assert.ok(!w.calls.some((c) => c.url.includes('/auth/refresh')))
  assert.ok(!JSON.stringify(w.calls).includes('browser-refresh'))
  const api = readFileSync(new URL('../api.js', import.meta.url), 'utf8')
  assert.match(api, /runs\?op=start'\), 'POST', \{ settings \}\)/)
})

test('a video waits when its sign-in is nearly out, then carries on with the one a look brings', async (t) => {
  const w = fakeWorld(t)
  const old = jwt(2, 'old')
  const clock = Date.now() - 1000
  w.put(_test.runKey('r1'), { ...newRun({ id: 'r1', owner: 'u1', settings: { topic: 'x' } }), tickKey: 'k', origin: 'https://site.test', stageClock: { stage: 'script', at: clock }, auth: encryptRecord({ access_token: old }), updated: Date.now() })
  const first = await _test.tick('r1', 'k')
  assert.equal(first.body.waiting, true)
  assert.equal(w.calls.length, 0, 'no step and no hand-off while waiting')
  const waiting = w.get(_test.runKey('r1'))
  assert.equal(waiting.status, 'running')
  assert.equal(waiting.steps, 0)

  const stale = await call('GET', '/api/youtube/runs?id=r1', old, ['r1'])
  assert.equal(stale.json.run.waiting, true, 'the page is told to renew')
  assert.ok(!w.calls.some((c) => c.url.includes('op=tick')))

  // It waited ten minutes: that must not count towards the step's time limit.
  waiting.waitingSince = Date.now() - 600000
  w.put(_test.runKey('r1'), waiting)
  const fresh = jwt(60, 'new')
  const look = await call('GET', '/api/youtube/runs?id=r1', fresh, ['r1'])
  assert.equal(look.json.run.waiting, false)
  assert.ok(w.calls.some((c) => c.url.includes('op=tick')), 'the look starts it again')
  assert.equal(decryptRecord(w.get(_test.authKey('r1'))).access_token, fresh)

  await _test.tick('r1', 'k')
  const after = w.get(_test.runKey('r1'))
  assert.equal(after.waitingSince, 0)
  assert.equal(after.steps, 1)
  assert.ok(after.stageClock.at >= clock + 599000)
})

test('someone else looking at a video cannot replace its sign-in', async (t) => {
  const w = fakeWorld(t)
  w.put(_test.runKey('r2'), { id: 'r2', owner: 'someone-else', status: 'running', auth: encryptRecord({ access_token: jwt(2) }) })
  const out = await call('GET', '/api/youtube/runs?id=r2', jwt(61), ['r2'])
  assert.equal(out.status, 404)
  assert.ok(!w.store.has(_test.authKey('r2')))
})

test('tokens without an end date never hold a video up', () => {
  assert.equal(tokenTooShort('opaque'), false)
  assert.equal(tokenTooShort(jwt(2)), true)
  assert.equal(tokenTooShort(jwt(30)), false)
})

test('signing out ends this sign-in only, with the user token', async (t) => {
  const seen = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init) => { seen.push({ url: String(url), init }); return new Response(null, { status: 204 }) }
  t.after(() => { globalThis.fetch = real })
  const go = async (token) => {
    const out = {}
    await handleSignOut({ method: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {} }, { setHeader() {}, end() { out.status = this.statusCode } }, { SUPABASE_SERVICE_ROLE_KEY: 'project-key' })
    return out.status
  }
  assert.equal(await go('user-token'), 200)
  assert.match(seen[0].url, /\/auth\/v1\/logout\?scope=local$/)
  assert.equal(seen[0].init.headers.Authorization, 'Bearer user-token')
  assert.equal(await go(''), 401)
  assert.equal(await go('project-key'), 401)
  assert.equal(seen.length, 1)
  const api = readFileSync(new URL('../api.js', import.meta.url), 'utf8')
  assert.doesNotMatch(api, /'\/api\/auth\/logout'/)
})

test('a busy sign-in service does not sign anyone out; a refused sign-in still does', () => {
  for (const m of ['Request rate limit reached', 'fetch failed', 'Too many requests', 'Service temporarily unavailable', 'Request timed out']) assert.equal(isInvalidRefreshError(m, 401), false, m)
  for (const m of ['Refresh token is not valid', 'Invalid Refresh Token: Refresh Token Not Found', 'Invalid Refresh Token: Already Used', 'Unauthorized']) assert.equal(isInvalidRefreshError(m, 401), true, m)
  assert.equal(isInvalidRefreshError('refresh returned no session', 502), false)
})
