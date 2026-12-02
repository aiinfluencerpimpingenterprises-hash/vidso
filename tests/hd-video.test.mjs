import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { falImageInput, imageSizeForAspect, SCENE_IMAGE_MODEL, SCENE_CHARACTER_MODEL } from '../lib/fal-image.js'
import { SCENE_ANIMATION_MODEL, falVideoInput } from '../lib/fal-video.js'
import { joinToolInput } from '../lib/scene-agent.js'
import { animatedMinutes, animatedFiveMinute } from '../lib/pricing.js'

test('scene pictures fill a 1080p frame, wide and tall', () => {
  assert.deepEqual(imageSizeForAspect('16:9', 'HD').image_size, { width: 1920, height: 1088 })
  assert.deepEqual(imageSizeForAspect('9:16', 'HD').image_size, { width: 1088, height: 1920 })
  assert.deepEqual(falImageInput('z-image-turbo', 'x', { aspect: '16:9', resolution: 'HD' }).input.image_size, { width: 1920, height: 1088 })
  // Nano Banana 2.1 (the scene model since 2 Dec 2026) takes a resolution, not a size: 2K is 2752x1536.
  const nb = falImageInput(SCENE_IMAGE_MODEL, 'x', { aspect: '16:9', resolution: '2K' })
  assert.equal(nb.endpoint, 'google/nano-banana-2.1')
  assert.deepEqual([nb.input.resolution, nb.input.aspect_ratio, nb.input.thinking_level, nb.input.image_size], ['2K', '16:9', 'minimal', undefined])
  // Other pictures (banners, thumbnails) keep their size.
  assert.deepEqual(imageSizeForAspect('16:9', '1K').image_size, { width: 1280, height: 720 })
})

test('clips are made in 768p, then upscaled; joins are 1080p', () => {
  assert.equal(falVideoInput(SCENE_ANIMATION_MODEL, 'x', { aspect: '16:9', duration: 4, image_urls: ['https://x/a.jpg'] }).input.resolution, '768P')
  assert.deepEqual(joinToolInput('join', { urls: ['https://x/a.mp4', 'https://x/b.mp4'], aspect: '9:16' }).resolution, { width: 1080, height: 1920 })
})

/** Ask the real image route for one picture and see what fal is sent and what is charged. */
async function ask(body) {
  for (const k of Object.keys(process.env)) if (/^(KV_|UPSTASH_|SUPABASE_)/.test(k)) delete process.env[k]
  process.env.FAL_KEY = 'test'
  const { default: handler } = await import('../api/generate/image.js')
  const { _resetStoreForTests, addSceneAllowance } = await import('../lib/usage-store.js')
  _resetStoreForTests?.()
  const me = { id: 'hd-user', email: 'hd@example.test', plan: 'plus', plan_status: 'active', created_at: new Date().toISOString() }
  if (body.scene) await addSceneAllowance(me, 1)
  let sent = null
  const real = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes('/api/user/me')) return new Response(JSON.stringify(me))
    sent = JSON.parse(init.body || '{}')
    return new Response(JSON.stringify({ request_id: 'abcdefgh1', status_url: 'https://queue.fal.run/x/requests/abcdefgh1/status', response_url: 'https://queue.fal.run/x/requests/abcdefgh1' }))
  }
  const out = { status: 0, body: '' }
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v }, getHeader() {}, end(b) { out.status = this.statusCode; out.body = b }, status(c) { this.statusCode = c; return this }, json(b) { out.status = this.statusCode; out.body = JSON.stringify(b) } }
  const { Readable } = await import('node:stream')
  const req = Object.assign(Readable.from([JSON.stringify(body)]), { method: 'POST', url: '/api/generate/image', headers: { authorization: 'Bearer hd-' + Math.random(), 'content-type': 'application/json' }, body })
  try { await handler(req, res) } finally { globalThis.fetch = real }
  return { sent, ...out }
}

test('the server draws every scene at the size its price is for, whatever an older page asks for', async () => {
  // An older page asks for 1K: it gets the 2K scene, at the scene price (asking for 4K needs a plan that allows 4K).
  for (const asked of ['1K', '2K']) {
    const scene = await ask({ prompt: 'a jar', model: SCENE_IMAGE_MODEL, scene: true, aspect_ratio: '16:9', quality: asked, resolution: asked, num_images: 1 })
    assert.equal(scene.sent?.resolution, '2K', scene.body)
    assert.equal(JSON.parse(scene.body).creditsCharged, 4)
  }
  assert.equal(SCENE_IMAGE_MODEL, SCENE_CHARACTER_MODEL)
})

test('every plan card still says how much animated video it really includes', () => {
  assert.deepEqual(['plus', 'pro', 'studio', 'agency'].map(animatedMinutes), [2, 5, 20, 41]) // Plus 510, Pro 1,000, Studio 3,900, Agency 7,750 credits
  const page = readFileSync(new URL('../lib/pricing.js', import.meta.url), 'utf8')
  assert.match(page, /animatedFiveMinute\(t\)/)
  assert.deepEqual(['pro', 'studio', 'agency'].map(animatedFiveMinute), [1, 4, 8]) // 5-minute animated long-form videos
})
