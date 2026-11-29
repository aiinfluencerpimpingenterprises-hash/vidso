import test from 'node:test'
import assert from 'node:assert/strict'
import { GOALS, ottoSteps, ottoNiches, ottoStyles, ottoQualities, planForVideo, videoCost, greetName, ottoSays, aboutShort } from '../lib/otto-setup.js'
import { NICHES } from '../lib/niches.js'
import { estimateVideoCredits } from '../lib/studio-credits.js'

test('everyone is asked the same questions, and nothing Otto already knows', () => {
  const base = ['style', 'quality', 'length', 'voice', 'captions']
  assert.deepEqual(ottoSteps({ goal: 'start' }), ['goal', 'niche', ...base])
  assert.deepEqual(ottoSteps({ goal: 'grow' }), ['goal', 'link', 'niche', ...base])
  assert.deepEqual(ottoSteps({ goal: 'grow', known: 'link' }), ['goal', 'link', ...base])
  assert.deepEqual(ottoSteps({ goal: 'grow', known: 'landing' }), ['goal', ...base])
})

test('every screen has a question, whatever the goal', () => {
  for (const goal of ['', ...GOALS.map((g) => g.id)]) {
    for (const s of [...ottoSteps({ goal }), 'building', 'ready']) assert.ok(ottoSays(s, { goal, mode: 'cheapest' }).ask.length > 5, `${goal}/${s}`)
  }
  assert.match(ottoSays('goal', {}, { name: 'Sam' }).reply, /^Hi Sam, I'm Otto/)
  assert.match(ottoSays('goal', {}).reply, /^Hi, I'm Otto/)
})

test('someone here to earn sees the best-paying niches first, and every niche is offered', () => {
  const earn = ottoNiches('earn')
  assert.equal(earn.length, NICHES.length)
  const tier = (id) => ({ high: 0, mid: 1, low: 2 })[NICHES.find((n) => n.id === id).pay]
  const order = earn.map((n) => tier(n.id))
  assert.deepEqual(order, [...order].sort())
  assert.equal(ottoNiches('start').length, NICHES.length)
})

test('styles suit the niche, or the genre for a typed niche', () => {
  for (const n of NICHES) assert.equal(ottoStyles({ nicheId: n.id }).length, 6, n.id)
  assert.equal(ottoStyles({ genre: 'mystery' }).length, 6)
  assert.ok(ottoStyles({}).length)
})

test('quality answers show the same credits a video is really charged', () => {
  for (const q of ottoQualities()) {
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

test('Otto only greets by a real first name', () => {
  assert.equal(greetName({ name: 'sam Carter', email: 'x@y.com' }), 'Sam')
  assert.equal(greetName({ name: 'brand.new.tester', email: 'brand.new.tester@y.com' }), '')
  assert.equal(greetName({ name: 'sam99', email: 'sam99@y.com' }), '')
  assert.equal(greetName({ name: 'coolchannel', email: 'coolchannel@y.com' }), '')
  assert.equal(greetName({ name: 'You' }), '')
  assert.equal(greetName(null), '')
})

test('what the channel is about reads without "Channel about"', () => {
  assert.equal(aboutShort('Channel about forgotten civilisations.'), 'forgotten civilisations')
  assert.match(ottoSays('style', { known: 'landing', about: 'Channel about lost ships' }).reply, /lost ships/)
})
