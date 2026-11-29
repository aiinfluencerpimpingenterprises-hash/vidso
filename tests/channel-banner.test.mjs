import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { channelBannerPrompt, BANNER_ASPECT, BANNER_MODEL } from '../lib/channel-banner.js'

test('a channel banner is a wide, text-free scene about the channel, in its style', () => {
  const p = channelBannerPrompt({ name: 'Scamproof School', about: 'channel about scams', visualStyle: 'stickman_cartoon' })
  assert.match(p, /Scamproof School/)
  assert.match(p, /about scams/)
  assert.match(p, /deadpan cartoon/)
  assert.match(p, /egg-shaped bald head/)
  assert.match(p, /No text/)
  assert.equal(BANNER_ASPECT, '16:9')
  assert.equal(BANNER_MODEL, 'nano-banana')
})

test('Studio shows the channel banner behind the header, not its profile picture', () => {
  const src = readFileSync(new URL('../lib/studio-hub.js', import.meta.url), 'utf8')
  assert.match(src, /p\.bannerUrl/)
  assert.doesNotMatch(src, /data-cf-go="brand" aria-label="Change channel"/)
  assert.match(src, /fvEnsureChannelBanner/)
})

test('black bars drawn into a banner are found, and a dark picture is left alone', async () => {
  const { findBars } = await import('../lib/banner-trim.js')
  const W = 8, H = 200
  const paint = (lum) => { const px = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.fill(lum(y, x), (y * W + x) * 4, (y * W + x) * 4 + 3); return px }
  assert.deepEqual(findBars(paint((y) => (y < 45 || y >= 155 ? 2 : 160)), W, H), { top: 47, bottom: 47 })
  assert.deepEqual(findBars(paint(() => 160), W, H), { top: 0, bottom: 0 })
  assert.deepEqual(findBars(paint(() => 4), W, H), { top: 0, bottom: 0 }) // dark all over: not bars
  assert.deepEqual(findBars(paint((y, x) => (x === 3 ? 90 : 4)), W, H), { top: 0, bottom: 0 }) // a night sky with a light in it
})
