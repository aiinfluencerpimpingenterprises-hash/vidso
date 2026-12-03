import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  creditCharge,
  creditsForUsd,
  estimateVideoCredits,
  sceneAllowance,
  usesSceneAllowance,
  videoCredits,
  falUsdForImage,
  falUsdForVideo,
  studioCreditView,
} from '../lib/studio-credits.js'

test('1 credit covers $0.025 of Fal cost, rounded up', () => {
  assert.equal(creditsForUsd(0.01), 1)
  assert.equal(creditsForUsd(0.039), 2)
  assert.equal(creditsForUsd(0.56), 23)
  assert.equal(creditsForUsd(3.2), 128)
})

test('video clips are H3 Max Turbo at $0.04 a second, and a scene clip adds its upscale to 1080p', () => {
  assert.equal(creditCharge({ kind: 'video', model: 'h3-max-turbo', duration: 4 }), 7)
  assert.equal(creditCharge({ kind: 'video', model: 'h3-max-turbo', duration: 3 }), 5)
  assert.equal(creditCharge({ kind: 'video', model: 'h3-max-turbo', duration: 10 }), 16)
  assert.ok(Math.abs(falUsdForVideo({ model: 'h3-max-turbo', duration: 4 }) - 0.16) < 1e-9)
  assert.equal(creditCharge({ kind: 'video', model: 'h3-max-turbo', duration: 4, scene: true }), 8)
  assert.equal(creditCharge({ kind: 'video', model: 'h3-max-turbo', duration: 3, scene: true }), 6)
  assert.equal(falUsdForVideo({ model: 'veo-3.1', duration: 8 }), 0)
})

test('image charges match Fal list prices', () => {
  assert.equal(creditCharge({ kind: 'image', model: 'nano-banana' }), 2)
  assert.equal(creditCharge({ kind: 'image', model: 'nano-banana-pro', resolution: '2K' }), 6)
  assert.equal(creditCharge({ kind: 'image', model: 'nano-banana-pro', resolution: '4K' }), 12)
  assert.equal(creditCharge({ kind: 'image', model: 'flux-2-pro', width: 1280, height: 720 }), 2)
  assert.equal(creditCharge({ kind: 'image', model: 'seedream-4.5' }), 2)
  assert.equal(creditCharge({ kind: 'image', model: 'seedream-5-lite' }), 2)
  assert.equal(creditCharge({ kind: 'image', model: 'gpt-image-2' }), 8) // high quality, ~1536x864, with reference images
  assert.equal(creditCharge({ kind: 'image', model: 'z-image-turbo' }), 1)
  assert.equal(falUsdForImage({ model: 'nano-banana-pro', resolution: '2K', numImages: 2 }), 0.30)
})

test('scene images: every picture is Nano Banana 2.1 at 4 credits, with or without a character, and none is free', async () => {
  const { SCENE_IMAGE_MODEL, SCENE_CHARACTER_MODEL } = await import('../lib/fal-image.js')
  assert.equal(SCENE_IMAGE_MODEL, 'nano-banana-2.1')
  assert.equal(SCENE_CHARACTER_MODEL, 'nano-banana-2.1')
  assert.equal(creditCharge({ kind: 'image', model: 'nano-banana-2.1', scene: true }), 4)
  assert.equal(creditCharge({ kind: 'image', model: 'nano-banana-2.1', scene: true, numImages: 2 }), 8)
  assert.equal(usesSceneAllowance({ scene: true, model: 'nano-banana-2.1' }), false)
  assert.equal(usesSceneAllowance({ scene: true, model: 'z-image-turbo' }), false)
  assert.equal(usesSceneAllowance({ scene: true, model: 'z-image-turbo', refs: ['https://x/y.png'] }), false)
  assert.equal(usesSceneAllowance({ scene: true, model: 'nano-banana' }), false)
  assert.equal(usesSceneAllowance({ model: 'z-image-turbo' }), false)
})

test('a video costs 8 credits a minute, plus 4 for each scene picture, plus animation', () => {
  assert.equal(videoCredits(600), 80)
  assert.equal(videoCredits(180), 24)
  assert.equal(videoCredits(91), 13)
  assert.equal(videoCredits(60), 1, 'a Short pays 1 minute credit')
  assert.equal(videoCredits(90), 1)
  assert.equal(videoCredits(0), 0)
  assert.equal(estimateVideoCredits({ seconds: 600 }).total, 80 + 86 * 4) // still scenes 6 to 8 seconds, 7 on average
  assert.equal(estimateVideoCredits({ seconds: 600, mode: 'balanced' }).total, 480 + 150 * 4)
  assert.equal(estimateVideoCredits({ seconds: 600, mode: 'cinematic', style: 'collage' }).total, 1280 + 150 * 4)
  assert.equal(estimateVideoCredits({ seconds: 600, mode: 'cinematic' }).total, 1936, 'the film look (tests/film.test.mjs)')
  assert.equal(estimateVideoCredits({ seconds: 600, character: true }).total, 80 + 86 * 4, 'a character costs nothing more: same model, same price')
  assert.equal(sceneAllowance(600, 'normal'), 88)
  assert.equal(sceneAllowance(60, 'rapid'), 17, 'no Rapid pace any more')
})

test('the animation estimate is exactly what its clips are charged', async () => {
  const { planScenes } = await import('../lib/visual-styles.js')
  const { videoModelById, SCENE_ANIMATION_MODEL } = await import('../lib/fal-video.js')
  const model = videoModelById(SCENE_ANIMATION_MODEL)
  // How video-run.js and the app pick each clip's length.
  const clipFor = (s) => model.durations.reduce((best, d) => (Math.abs(d - s) < Math.abs(best - s) ? d : best), model.durations[0])
  for (const seconds of [45, 180, 300, 510, 600]) for (const pace of ['normal', 'rapid']) for (const mode of ['balanced', 'cinematic']) {
    const clips = planScenes({ text: 'word '.repeat(2000), duration: seconds, pace, mode }).filter((x) => x.animate)
    const charged = clips.reduce((n, x) => n + creditCharge({ kind: 'video', model: model.id, duration: clipFor(x.end - x.start), scene: true }), 0)
    assert.equal(estimateVideoCredits({ seconds, pace, mode, style: 'collage' }).animation, charged, `${seconds}s ${pace} ${mode}`)
  }
  assert.equal(estimateVideoCredits({ seconds: 0, mode: 'cinematic' }).total, 0)
})

test('stock footage is not a Fal credit charge', () => {
  assert.equal(falUsdForVideo({ model: 'stock', duration: 5 }), 0)
})

test('credit view adds last month\'s rollover', () => {
  const view = studioCreditView(
    { plan_status: 'active', plan: 'plus' },
    { studio_credits_used: 100, credits_carry: 40 },
  )
  assert.equal(view.remaining, 450) // Plus has 510 a month
  assert.equal(view.carry, 40)
})

test('studio credit view is independent of long-form counts', () => {
  const view = studioCreditView(
    { plan_status: 'active', plan: 'plus' },
    { long_form_used: 9, studio_credits_used: 56 },
  )
  assert.equal(view.limit, 510)
  assert.equal(view.remaining, 454)
  assert.equal(view.compact, '454 cr')
})

test('a still long-form picture costs 2 credits on Plus and Pro and 4 elsewhere; other pictures stay at 4', () => {
  const pic = (more) => creditCharge({ kind: 'image', model: 'nano-banana-2.1', scene: true, resolution: '2K', numImages: 1, ...more })
  assert.deepEqual(['plus', 'pro', 'studio', 'agency', ''].map((tier) => pic({ still: true, tier })), [2, 2, 4, 4, 4])
  assert.equal(pic({ tier: 'plus' }), 4, 'a Short or an animated scene')
  assert.equal(creditCharge({ kind: 'image', model: 'nano-banana-2.1', still: true, tier: 'plus' }), creditCharge({ kind: 'image', model: 'nano-banana-2.1' }), 'not a scene: its usual price')
})
