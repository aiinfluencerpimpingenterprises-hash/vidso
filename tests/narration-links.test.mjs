import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'
import { NARRATION_GONE, editNote, linkEndsAt, narrationEnded, narrationEndsAt } from '../lib/narration-links.js'

const signed = (date = '20261201T000000Z', secs = 604800, n = 1) => `https://bucket.acct.r2.cloudflarestorage.com/narration/u/${n}.mp3?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=${date}&X-Amz-Expires=${secs}&X-Amz-Signature=abc`
const HOUR = 3600e3
const END = Date.UTC(2026, 11, 8)

test('a signed link says when it ends; other links do not end', () => {
  assert.equal(linkEndsAt(signed()), END)
  for (const u of ['https://x.supabase.co/a.mp3', 'blob:https://x/1', '', null, undefined, 'nope', signed('bad'), signed('20261201T000000Z', 0), signed('20261201T000000Z', 'x')]) assert.equal(linkEndsAt(u), 0, String(u))
})

test('a video can be changed until an hour before its first part ends', () => {
  const media = { voiceover_url: signed(), voiceover_urls: [signed('20261203T000000Z'), signed(), 'https://x.supabase.co/a.mp3'] }
  assert.equal(narrationEndsAt(media), END - HOUR)
  assert.equal(narrationEnded(media, END - HOUR - 1), false)
  assert.equal(narrationEnded(media, END - HOUR), true)
  for (const m of [null, {}, { voiceover_url: 'https://x.supabase.co/a.mp3' }]) assert.equal(narrationEnded(m, END * 2), false)
})

test('people are told until when, and why not after', () => {
  assert.match(editNote(END, END - 3 * 24 * HOUR), /^You can edit it until .*8/)
  assert.match(editNote(END, END - HOUR), /^You can edit it until /)
  assert.match(editNote(END, END), /can’t be edited anymore/)
  assert.equal(editNote(0), '')
  assert.equal(editNote(undefined), '')
  assert.match(NARRATION_GONE, /finished video isn’t affected/)
})

test('every change is refused before it can cost anything', () => {
  const page = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  const start = (name) => { const i = page.indexOf(`window.${name} = `); assert.ok(i > 0, name); return page.slice(i, i + 1400) }
  for (const name of ['fvRedrawScene', 'fvAnimateScene', 'fvRepaceScenes', 'fvRenderSceneEdits', 'fvAgentsRerender', 'fvStudioRender', 'fvStartExport']) {
    const body = start(name)
    const guard = body.indexOf('narrationEnded(fvState.media)')
    assert.ok(guard > 0, name + ' checks')
    for (const cost of ['api.generate', 'fvApplyAiScenes(', 'fvTimelineFromScenes(', 'startRender', 'fvCrewSet(']) { const at = body.indexOf(cost); assert.ok(at < 0 || guard < at, `${name}: checks before ${cost}`) }
  }
})

// ── joining the parts on our server ──────────────────────────────────────────
for (const k of Object.keys(process.env)) if (/^(KV_|UPSTASH_|SUPABASE_)/.test(k)) delete process.env[k]
const SECRET = 'd'.repeat(64)
process.env.TUBEOPS_GATE_SECRET = SECRET
const { default: gate } = await import('../api/gate/[...path].js')
const member = { id: 'm1', email: 'm1@example.test', plan: 'plus', plan_status: 'active', created_at: new Date().toISOString() }
let n = 0

async function join({ user = member, reply = ok, urls = [signed(undefined, undefined, 1), signed(undefined, undefined, 2)] } = {}) {
  const calls = []
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('/api/user/me')) return new Response(JSON.stringify(user))
    calls.push({ url: u, secret: init.headers?.['X-TubeOps-Gate'], body: init.body })
    return reply()
  }
  const out = {}
  const res = { statusCode: 200, setHeader() {}, getHeader() {}, end(b) { out.status = this.statusCode; out.body = JSON.parse(b) } }
  const body = { urls }
  const req = Object.assign(Readable.from([JSON.stringify(body)]), { method: 'POST', url: '/api/gate/media?p=concat', query: {}, headers: { authorization: 'Bearer join-' + n++, 'x-vidso-path': 'media/concat' }, body })
  try { await gate(req, res) } finally { globalThis.fetch = real }
  return { ...out, calls }
}
const ok = () => new Response(JSON.stringify({ url: signed('20261202T000000Z', 604800, 'joined') }))

test('Railway joins the parts, in order: no audio comes through here', async () => {
  const urls = [signed(undefined, undefined, 2), 'https://media.example.test/media/u/1.mp3']
  const out = await join({ urls })
  assert.equal(out.status, 200, JSON.stringify(out.body))
  assert.match(out.body.url, /joined\.mp3\?X-Amz/)
  assert.equal(out.calls.length, 1)
  assert.match(out.calls[0].url, /\.railway\.app\/api\/faceless\/narration\/join$/)
  assert.equal(out.calls[0].secret, SECRET)
  assert.deepEqual(JSON.parse(out.calls[0].body), { urls })
})

test('when Railway can\'t join them, the problem is passed on and nothing is made up', async () => {
  for (const [reply, status] of [
    [() => new Response(JSON.stringify({ error: 'That file is not in TubeOps storage' }), { status: 400 }), 400],
    [() => new Response('oops', { status: 502 }), 502],
    [() => new Response('{}'), 502],
    [() => new Response(JSON.stringify({ url: 'http://plain.test/a' })), 502],
    [() => { throw new TypeError('network') }, 503],
  ]) {
    const out = await join({ reply })
    assert.equal(out.status, status)
    assert.ok(out.body.error)
    assert.equal(out.body.url, undefined)
  }
})

test('without a plan nothing is asked of Railway', async () => {
  const out = await join({ user: { ...member, id: 'none', email: 'none@example.test', plan: 'free', plan_status: 'inactive' } })
  assert.equal(out.status, 402)
  assert.deepEqual(out.calls, [])
})

test('only secure links are passed on', async () => {
  for (const bad of ['http://x.supabase.co/a.mp3', 'file:///etc/passwd']) {
    const out = await join({ urls: [signed(), bad] })
    assert.equal(out.status, 400)
    assert.deepEqual(out.calls, [])
  }
})
