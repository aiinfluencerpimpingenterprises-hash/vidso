import test from 'node:test'
import assert from 'node:assert/strict'
import { shotTexts, shotPhrases, assignClips } from '../lib/stock-match.js'
import { stockPrompt, parseScenes } from '../lib/scene-agent.js'

const tl = [{ id: 'a', url: 'a.mp4', start: 0, end: 4, query: 'cargo ships' }, { id: 'a', url: 'a.mp4', start: 4, end: 8, query: 'cargo ships' }, { id: 'b', url: 'b.mp4', start: 8, end: 12, query: 'ports' }]

test('each shot gets the words spoken during it', () => {
  const words = [{ word: 'In', start: 0, end: 0.3 }, { word: '1956', start: 0.3, end: 1 }, { word: 'a', start: 4.2, end: 4.3 }, { word: 'trucker', start: 4.3, end: 5 }, { word: 'changed', start: 9, end: 9.5 }]
  assert.deepEqual(shotTexts(tl, words), ['In 1956', 'a trucker', 'changed'])
  // No timings: the script is split by time.
  assert.deepEqual(shotTexts(tl, [], 'one two three four five six'), ['one two', 'three four', 'five six'])
})

test('phrases are tidied, missing ones fall back, and the number of searches is capped', () => {
  assert.deepEqual(shotPhrases(tl, { 0: '1950s Truck, on a dock!', 2: '' }), ['1950s truck on a dock', 'cargo ships', 'ports'])
  const many = Array.from({ length: 6 }, (_, i) => ({ start: i, end: i + 1, query: 'q' + i }))
  const p = shotPhrases(many, {}, 3)
  assert.equal(new Set(p).size, 3)
  assert.deepEqual(p.slice(3), ['q2', 'q2', 'q2'])
})

test('no clip is used twice when the searches found enough', () => {
  const found = { 'old truck': [{ id: 'x', url: 'x.mp4' }, { id: 'y', url: 'y.mp4' }], 'ports': [{ id: 'x', url: 'x.mp4' }, { id: 'z', url: 'z.mp4' }] }
  const out = assignClips(tl, ['old truck', 'old truck', 'ports'], found)
  assert.deepEqual(out.timeline.map((s) => s.id), ['x', 'y', 'z'])
  assert.equal(out.repeats, 0)
  assert.equal(out.replaced, 3)
  assert.equal(out.timeline[0].start, 0) // timings are kept
  assert.equal(out.timeline[0].query, 'old truck')
})

test('a search that found nothing keeps the original clip, and a repeat borrows from another search', () => {
  const out = assignClips(tl, ['nothing', 'nothing', 'ports'], { ports: [{ id: 'z', url: 'z.mp4' }, { id: 'w', url: 'w.mp4' }] })
  assert.equal(out.timeline[0].id, 'a')
  assert.notEqual(out.timeline[1].id, 'a') // was a repeat of shot 1
  assert.equal(out.repeats, 0)
})

test('tall clips are not put in a wide video', () => {
  const out = assignClips([tl[0]], ['p'], { p: [{ id: 'tall', url: 't.mp4', width: 720, height: 1280 }, { id: 'wide', url: 'w.mp4', width: 1920, height: 1080 }] })
  assert.equal(out.timeline[0].id, 'wide')
})

test('the stock prompt asks for short search phrases and its answer parses', () => {
  const p = stockPrompt({ scenes: [{ i: 0, text: 'In 1956 a trucker loaded a truck onto a ship.' }], topic: 'Shipping containers' })
  assert.match(p, /search phrase/i)
  assert.match(p, /0: In 1956/)
  assert.deepEqual(parseScenes('{"scenes":[{"i":0,"prompt":"1950s truck at dock"}]}', new Set([0])), { 0: '1950s truck at dock' })
})
