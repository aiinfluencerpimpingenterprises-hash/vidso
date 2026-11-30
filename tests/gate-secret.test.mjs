import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const SECRET = 'c'.repeat(64)
for (const k of Object.keys(process.env)) if (/^(KV_|UPSTASH_|SUPABASE_)/.test(k)) delete process.env[k]
process.env.TUBEOPS_GATE_SECRET = SECRET
const { runGatedApi, railwayFetch, ruleFor } = await import('../lib/gate-run.js')

const PAID = [
  ['POST', 'faceless/script'], ['POST', 'faceless/script/section'], ['POST', 'faceless/media'], ['POST', 'faceless/render'],
  ['POST', 'faceless/broll/search'], ['POST', 'tts/generate'], ['POST', 'transcribe'], ['POST', 'autoclip'], ['GET', 'autoclip/abc'],
  ['POST', 'download/analyze'], ['POST', 'download/info'], ['POST', 'download/search'], ['POST', 'commentary'], ['POST', 'commentary/script'],
  ['POST', 'ranking'], ['POST', 'reframe'], ['POST', 'caption/burn'],
]
const UNCOVERED = [['POST', 'generate/image'], ['POST', 'generate/video-caption'], ['GET', 'download/clip'], ['GET', 'download/stream'], ['POST', 'reframe/abc/render'], ['PUT', 'faceless/media'], ['POST', 'something-new']]

async function sent(fn) {
  const real = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), secret: init.headers?.['X-TubeOps-Gate'] })
    return new Response(JSON.stringify({ jobId: 'j1' }), { status: 200 })
  }
  try { const out = await fn(); return { out, calls } } finally { globalThis.fetch = real }
}
const go = (user, method, subpath, body = {}) => sent(() => runGatedApi({ token: 't', user, method, subpath, body }))
const nobody = { id: 'no-plan', email: 'no-plan@example.test', plan: 'free', plan_status: 'inactive' }
const FULL = { script: { full_script: 'one two three four five six' }, duration_seconds: 180, duration_id: 'long_180', topic: 'x' }

test('someone without a plan never reaches Railway with the secret, whatever they ask for', async () => {
  for (const [m, p] of [...PAID, ...UNCOVERED]) for (const body of [{}, FULL]) {
    const { calls } = await go({ ...nobody }, m, p, body)
    assert.ok(calls.every((c) => !c.secret), `${m} ${p} ${Object.keys(body).length ? 'full' : 'empty'}`)
  }
})

test('even a paying customer does not get the secret on a request no rule checks', async () => {
  const member = { id: 'member', email: 'member@example.test', plan: 'plus', plan_status: 'active' }
  for (const [m, p] of UNCOVERED) {
    assert.equal(ruleFor(m, p).type, 'forward', p)
    assert.ok((await go({ ...member }, m, p)).calls.every((c) => !c.secret), `${m} ${p}`)
  }
  const ok = await go({ ...member }, 'POST', 'transcribe', { file_url: 'https://example.test/a.mp3' })
  assert.equal(ok.calls.length, 1)
  assert.equal(ok.calls[0].secret, SECRET)
})

test('the secret is only added when asked for', async () => {
  assert.equal((await sent(() => railwayFetch('t', 'GET', 'faceless/media/j1'))).calls[0].secret, undefined)
  assert.equal((await sent(() => railwayFetch('t', 'POST', 'faceless/media', {}, undefined, { checked: true }))).calls[0].secret, SECRET)
})

test('the page sends the video maker\'s paid requests through the checks', () => {
  const api = readFileSync(new URL('../api.js', import.meta.url), 'utf8')
  for (const p of ['/api/faceless/script', '/api/faceless/script/section', '/api/faceless/media', '/api/faceless/render', '/api/faceless/broll/search', '/api/transcribe', '/api/tts/generate']) {
    assert.ok(api.includes(`gatedReq('POST', '${p}'`), p)
    assert.ok(!api.includes(` req('POST', '${p}'`), p + ' also goes straight to Railway')
  }
})
