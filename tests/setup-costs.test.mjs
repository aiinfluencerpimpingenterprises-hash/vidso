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
  assert.equal(plan(600, 'cheapest'), 'plus')
  assert.equal(plan(600, 'cinematic'), 'pro') // more credits than Plus includes
  assert.equal(plan(1200, 'cheapest'), 'pro') // longer than Plus makes
  assert.equal(plan(1800, 'cheapest'), 'studio')
})
