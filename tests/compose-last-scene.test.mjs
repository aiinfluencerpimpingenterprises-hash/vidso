import test from 'node:test'
import assert from 'node:assert/strict'
import { COMPOSE_TAIL_MS, runCompose } from '../lib/scene-agent.js'

/**
 * fal's compose as measured on real output (Dec 2026): one 40ms frame per keyframe, each placed by the durations of
 * the keyframes before it (timestamps ignored), and the last keyframe's duration ignored. Returns the picture shown
 * at each moment and where the video ends.
 */
function composeLikeFal(keyframes) {
  const frames = []
  let at = 0
  for (const k of keyframes) { frames.push({ at, url: k.url }); at += k.duration }
  const end = frames.at(-1).at + 40
  return { end, at: (ms) => (ms >= end ? null : frames.filter((f) => f.at <= ms).at(-1).url) }
}

async function sent(segments) {
  let body
  const fetchImpl = async (_url, init) => { body = JSON.parse(init.body); return { ok: true, json: async () => ({ request_id: 'req-12345678' }) } }
  const out = await runCompose({ segments, falKey: 'k', fetchImpl })
  return { out, keyframes: body.tracks[0].keyframes }
}

test('compose keeps the last still scene for its full time (it used to last one frame)', async () => {
  // The broken Short zlJTaanT-gog: three scenes of 4.38s, narration 13.14s; the joined clip was 8.8s.
  const segments = [1, 2, 3].map((n) => ({ url: `https://x/${n}.jpg`, ms: 4380 }))
  const { out, keyframes } = await sent(segments)
  assert.equal(out.ms, 13140, 'the piece still claims only the scenes’ own time')
  const video = composeLikeFal(keyframes)
  assert.ok(video.end >= 13140 + 200, `video ends at ${video.end}ms, past the narration with room for frame rounding`)
  for (const [n, from, to] of [[1, 0, 4380], [2, 4380, 8760], [3, 8760, 13140]]) {
    assert.equal(video.at(from + 40), `https://x/${n}.jpg`, `scene ${n} near its start`)
    assert.equal(video.at(to - 40), `https://x/${n}.jpg`, `scene ${n} near its end`)
  }
})

test('the closing copy of the last picture follows it and is the only extra keyframe', async () => {
  const segments = [{ url: 'https://x/a.jpg', ms: 2000 }, { url: 'https://x/b.jpg', ms: 3000 }]
  const { keyframes } = await sent(segments)
  assert.equal(keyframes.length, 3)
  assert.deepEqual(keyframes.map((k) => k.url), ['https://x/a.jpg', 'https://x/b.jpg', 'https://x/b.jpg'])
  assert.deepEqual(keyframes.map((k) => k.timestamp), [0, 2000, 5000 + COMPOSE_TAIL_MS])
  assert.equal(keyframes[1].duration, 3000 + COMPOSE_TAIL_MS)
  // A single still is held for its whole time too.
  const one = composeLikeFal((await sent([{ url: 'https://x/only.jpg', ms: 6000 }])).keyframes)
  assert.equal(one.at(5900), 'https://x/only.jpg')
})
