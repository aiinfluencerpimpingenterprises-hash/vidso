import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Readable } from 'node:stream'

for (const k of Object.keys(process.env)) if (/^(KV_|UPSTASH_|SUPABASE_)/.test(k)) delete process.env[k]
const SECRET = 'e'.repeat(64)
Object.assign(process.env, { TUBEOPS_GATE_SECRET: SECRET, FAL_KEY: 'test-fal', YOUTUBE_TOKEN_SECRET: 'x'.repeat(32) })
const { keepFalFiles, railwayMedia, saveRenderOnRailway } = await import('../lib/railway-media.js')
const { startYoutubeUpload, uploadedVideo, videoForUpload } = await import('../lib/youtube.js')
const { falJobHandle } = await import('../api/_lib/fal-job.js')

const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
const FAL = 'https://v3.fal.media/files/a/clip.mp4'
const KEPT = 'https://media.example.test/media/u/kept/1.mp4'

test('only the known file requests can be made, as small JSON, with the sign-in and the secret', async () => {
  const calls = []
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return json({ ok: true }) }
  for (const bad of ['user/me', 'files/../user/me', 'faceless/render/../../save', 'faceless/render/x', 'files/keep?x=1', '']) {
    await assert.rejects(() => railwayMedia('t', bad, {}, { fetchImpl }), (e) => e.status === 400, bad)
  }
  assert.equal(calls.length, 0)
  await railwayMedia('tok', 'files/keep', { url: FAL }, { fetchImpl })
  const { url, init } = calls[0]
  assert.match(url, /^https:\/\/[\w.-]+\.railway\.app\/api\/files\/keep$/)
  assert.deepEqual([init.headers.Authorization, init.headers['X-TubeOps-Gate'], init.body], ['Bearer tok', SECRET, JSON.stringify({ url: FAL })])
})

test('a finished video is saved by its render id, and a problem keeps its status', async () => {
  const calls = []
  const rec = await saveRenderOnRailway('t', 'job-1234', 'My video', { fetchImpl: async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return json({ url: KEPT, id: 'f1' }) } })
  assert.equal(rec.url, KEPT)
  assert.match(calls[0].url, /\/api\/faceless\/render\/job-1234\/save$/)
  assert.match(calls[0].body.name, /^Long-form-.*\.mp4$/)
  for (const id of ['', '../x', 'a/b/c/d']) await assert.rejects(() => saveRenderOnRailway('t', id, 'x', { fetchImpl: async () => assert.fail('asked') }), (e) => e.status === 400)
  const reply = (r) => ({ fetchImpl: async () => r })
  await assert.rejects(() => saveRenderOnRailway('t', 'job-1234', 'x', reply(json({ error: 'Render not found' }, 404))), (e) => e.status === 404 && e.message === 'Render not found')
  await assert.rejects(() => saveRenderOnRailway('t', 'job-1234', 'x', reply(json({}))), (e) => e.status === 502)
  await assert.rejects(() => saveRenderOnRailway('t', 'job-1234', 'x', reply(new Response('<html>', { status: 200 }))), (e) => e.status === 502)
})

test('what fal made is kept in order; one that can\'t be copied keeps its fal link', async () => {
  const warn = console.warn; console.warn = () => {}
  try {
    const asked = []
    const out = await keepFalFiles('t', [FAL, 'https://elsewhere.test/a.png', 'https://v3.fal.media/b.png', 'https://evilfal.media/c.png', 'nope'], {
      fetchImpl: async (_, init) => { const { url } = JSON.parse(init.body); asked.push(url); return url === FAL ? json({ url: KEPT, kept: true }) : json({ error: 'x' }, 502) },
    })
    assert.deepEqual(out, [KEPT, 'https://elsewhere.test/a.png', 'https://v3.fal.media/b.png', 'https://evilfal.media/c.png', 'nope'])
    assert.deepEqual(asked, [FAL, 'https://v3.fal.media/b.png'])
    assert.deepEqual(await keepFalFiles('t', [FAL], { fetchImpl: async () => { throw new TypeError('network') } }), [FAL])
  } finally { console.warn = warn }
})

// ── the picture and clip status route ────────────────────────────────────────
let n = 0
async function status({ rid = 'request-aaaa1', handleFor = rid, response = rid, keep = () => json({ url: KEPT, kept: true }) } = {}) {
  const { default: handler } = await import('../api/generate/image-status.js')
  const me = { id: 'keep-user', email: 'keep@example.test', plan: 'plus', plan_status: 'active', created_at: new Date().toISOString() }
  const handle = handleFor ? falJobHandle({ user: me, requestId: handleFor, charge: 1 }) : ''
  if (handleFor) assert.ok(handle, 'a sealed handle')
  const kept = []
  const real = globalThis.fetch
  const warn = console.warn; console.warn = () => {}
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.includes('/api/user/me')) return json(me)
    if (u.endsWith('/api/files/keep')) { kept.push({ ...JSON.parse(init.body), auth: init.headers.Authorization }); return keep() }
    if (u.endsWith('/status')) return json({ status: 'COMPLETED' })
    return json({ images: [{ url: 'https://v3.fal.media/pic.png', width: 10, height: 10 }] })
  }
  const out = {}
  const res = { statusCode: 200, setHeader() {}, getHeader() {}, end(b) { out.status = this.statusCode; out.body = JSON.parse(b) } }
  const q = (id) => `https://queue.fal.run/fal-ai/x/requests/${id}`
  const body = { statusUrl: q(rid) + '/status', responseUrl: q(response), ...(handle ? { handle } : {}) }
  const req = Object.assign(Readable.from([JSON.stringify(body)]), { method: 'POST', url: '/api/generate/image-status', headers: { authorization: 'Bearer keep-' + n++ }, body })
  try { await handler(req, res) } finally { globalThis.fetch = real; console.warn = warn }
  return { ...out, kept }
}

test('a finished picture from the user\'s own job comes back with its lasting link', async () => {
  const out = await status()
  assert.deepEqual([out.status, out.body.done, out.body.urls], [200, true, [KEPT]])
  assert.equal(out.kept.length, 1)
  assert.equal(out.kept[0].url, 'https://v3.fal.media/pic.png')
  assert.match(out.kept[0].auth, /^Bearer keep-/)
})

test('nothing is copied for a job we did not start, and a failed copy never loses a paid picture', async () => {
  for (const o of [{ handleFor: '' }, { handleFor: 'request-bbbb2' }, { response: 'request-cccc3' }]) {
    const out = await status(o)
    assert.deepEqual([out.body.urls, out.kept.length], [['https://v3.fal.media/pic.png'], 0], JSON.stringify(o))
  }
  for (const keep of [() => json({ error: 'full' }, 503), () => { throw new TypeError('network') }]) {
    const out = await status({ keep })
    assert.deepEqual([out.status, out.body.done, out.body.urls], [200, true, ['https://v3.fal.media/pic.png']])
  }
})

// ── YouTube ──────────────────────────────────────────────────────────────────
test('YouTube is told the size first, and only its one-time address comes back', async () => {
  const real = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url: String(url), init }); return new Response('{}', { headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=1' } }) }
  try {
    assert.match(await startYoutubeUpload({ accessToken: 'google', size: 1234, title: 'Hi' }), /upload_id=1$/)
    await assert.rejects(() => startYoutubeUpload({ accessToken: 'google', size: 0 }), /empty/)
  } finally { globalThis.fetch = real }
  assert.equal(calls.length, 1)
  assert.equal(calls[0].init.headers['X-Upload-Content-Length'], '1234')
  assert.equal(typeof calls[0].init.body, 'string')
  assert.deepEqual(uploadedVideo({ id: 'abc', snippet: { title: 'T' }, status: { privacyStatus: 'private' } }), {
    videoId: 'abc', url: 'https://www.youtube.com/watch?v=abc', studioUrl: 'https://studio.youtube.com/video/abc/edit', title: 'T', privacy: 'private',
  })
})

test('an upload uses Railway\'s copy, or the saved video once that copy is gone', async () => {
  const url = KEPT
  const sizes = (status) => async (v) => { if (v.render_job_id && status) throw Object.assign(new Error('x'), { status }); return { size: v.url ? 2 : 1 } }
  assert.deepEqual(await videoForUpload({ renderJobId: 'j1', videoUrl: url }, sizes()), { from: { render_job_id: 'j1' }, size: 1 })
  assert.deepEqual(await videoForUpload({ renderJobId: 'j1', videoUrl: url }, sizes(404)), { from: { url }, size: 2 })
  assert.deepEqual(await videoForUpload({ video_url: url }, sizes()), { from: { url }, size: 2 })
  await assert.rejects(() => videoForUpload({ renderJobId: 'j1' }, sizes(404)), (e) => e.status === 404)
  await assert.rejects(() => videoForUpload({ renderJobId: 'j1', videoUrl: url }, sizes(403)), (e) => e.status === 403) // someone else's
  await assert.rejects(() => videoForUpload({ videoUrl: 'blob:x' }, sizes()), /Missing video/)
})

// ── nothing big goes through the website's host ──────────────────────────────
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')

test('no server code reads or sends on a customer\'s file', () => {
  for (const p of ['lib/runs-api.js', 'lib/youtube.js', 'lib/image-history.js', 'lib/faceless-studio-api.js', 'lib/gate-run.js', 'api/gate/[...path].js', 'api/generate/image-status.js']) {
    assert.doesNotMatch(read(p), /safeFetch\(|\/download['"`]|arrayBuffer\(\)/, p)
  }
  const yt = read('lib/youtube.js')
  const up = yt.slice(yt.indexOf('export async function uploadYoutubeFromArgs'), yt.indexOf('export async function saveYoutubeFromGoogleTokens'))
  assert.doesNotMatch(up.slice(up.indexOf("'files/youtube'")), /access_token/) // Railway never gets the YouTube sign-in
})

test('the page sends uploads, and fetches a backup video, straight from Railway', () => {
  const api = read('api.js')
  assert.match(api, /reqTo\(RAILWAY \+ '\/api\/upload', 'POST'/)
  assert.match(api, /fetch\(RAILWAY \+ `\/api\/faceless\/render\/\$\{jobId\}\/download`/)
  assert.doesNotMatch(read('lib/faceless-studio.js'), /downloadRender|upload\.file/)
})

test('joined scenes are joined again after a few days, because fal may not keep them', () => {
  const page = read('dashboard/index.html')
  const at = page.indexOf('async function fvTimelineFromScenes(')
  const body = page.slice(at, page.indexOf('window.fvSceneProject', at))
  assert.match(body, /proj\.joinedAt\) \|\| 0\) < 3 \* 24 \* 60 \* 60 \* 1000/)
  assert.match(body, /if \(!fresh\) proj\.joinedAt = Date\.now\(\)/) // reusing one never makes it look newer
})
