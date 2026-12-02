import test from 'node:test'
import assert from 'node:assert/strict'
import { qualityOptions, planForVideo, videoCost } from '../lib/setup-costs.js'
import { estimateVideoCredits } from '../lib/studio-credits.js'

test('quality answers show the same credits a video is really charged', () => {
  for (const q of qualityOptions()) {
    assert.equal(q.credits, estimateVideoCredits({ seconds: 600, mode: q.id }).total)
    assert.ok(q.name && q.note)
  }
})

test('the suggested plan covers the length and the credits', () => {
  const plan = (seconds, mode) => planForVideo({ seconds, credits: videoCost({ seconds, mode }) })
  assert.equal(plan(600, 'cheapest'), 'pro') // 680 credits: 80 for the minutes, 600 for 150 pictures
  assert.equal(plan(300, 'cinematic'), 'studio') // more credits than Pro includes
  assert.equal(plan(600, 'cinematic'), 'studio') // more than Pro includes
  assert.equal(planForVideo({ seconds: 600, credits: 2030 }), 'agency') // more than Studio includes
})

test('a channel picks Still or Animated, and one set up as partly animated keeps it', async () => {
  const { videoKinds, videoKindOf } = await import('../lib/setup-costs.js')
  const { videoPlan } = await import('../lib/studio-flow.js')
  assert.deepEqual(videoKinds({}).map((k) => k.name), ['Still', 'Animated'])
  assert.deepEqual(videoKinds({ mode: 'balanced' }).map((k) => k.name), ['Still', 'Partly animated', 'Animated'])
  // A channel without the setting, or with one we don't know, is what it always was: stills.
  for (const m of [undefined, '', 'nope', 'cheapest']) assert.equal(videoKindOf(m).name, 'Still')
  const [still, moving] = videoKinds({ seconds: 600 })
  assert.equal(still.credits, videoCost({ seconds: 600, mode: 'cheapest' }))
  assert.equal(moving.credits, videoCost({ seconds: 600, mode: 'cinematic' }))
  assert.ok(moving.credits > still.credits && moving.minutes > still.minutes)
  assert.equal(videoPlan({ seconds: 600, mode: still.id }).animated, 0)
  const all = videoPlan({ seconds: 600, mode: moving.id })
  assert.equal(all.animated, all.count)
})
