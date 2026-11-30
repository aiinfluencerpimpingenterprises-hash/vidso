import test from 'node:test'
import assert from 'node:assert/strict'
import { measuredPace, recordPace, paceFor, cleanPace, learnPace, voicePace, STARTING_PACE } from '../lib/voice-pace.js'
import { WORDS_PER_MINUTE, facelessScriptPayload, facelessMediaPayloadExtras, enrichScriptBody, targetSectionCount, wordsPerSection, targetWordsFromSeconds, trimSpokenText } from '../lib/faceless-length.js'

test('a narration tells its voice pace; tiny or broken ones are ignored', () => {
  assert.equal(Math.round(measuredPace(396, 143)), 166) // the 3 min video that came out 2:23
  assert.equal(measuredPace(20, 10), 0)
  assert.equal(measuredPace(500, 30), 0) // 1000 wpm: audio missing a part
  assert.equal(measuredPace(100, 0), 0)
})

test('the store keeps a running pace per voice, leaning on the newest', () => {
  let st = recordPace({}, 'laura', 396, 143)
  assert.equal(Math.round(st.laura.wpm), 166)
  st = recordPace(st, 'laura', 300, 120) // 150 wpm
  assert.equal(Math.round(st.laura.wpm), 158)
  assert.equal(st.laura.n, 2)
  assert.equal(paceFor(st, 'laura'), 158)
  assert.equal(paceFor(st, 'someone-else'), STARTING_PACE)
  assert.deepEqual(recordPace(st, '', 300, 120), st)
})

test('paces from a request are clamped to what a narrator can do', () => {
  assert.equal(cleanPace(undefined), WORDS_PER_MINUTE)
  assert.equal(cleanPace('abc'), WORDS_PER_MINUTE)
  assert.equal(cleanPace(999), 210)
  assert.equal(cleanPace(50), 120)
  assert.equal(cleanPace(172.4), 172)
})

test('scripts are sized for the voice pace, in the browser payload, media extras and the server gate', () => {
  const p = facelessScriptPayload({ topic: 'Why cats purr', aspect: '16:9', durationId: 'long_180', durationSeconds: 180, wpm: 150 })
  assert.equal(p.target_words, 450)
  assert.equal(p.words_per_minute, 150)
  assert.match(p.brief, /about 450 words at 150 words per minute/)
  assert.equal(facelessScriptPayload({ topic: 'x', aspect: '16:9', durationId: 'long_180', durationSeconds: 180 }).target_words, 495)
  assert.equal(facelessMediaPayloadExtras('long_180', 180, 180).target_words, 540)
  const g = enrichScriptBody({ topic: 'Why cats purr', duration_id: 'long_180', words_per_minute: 180 }, 180)
  assert.equal(g.target_words, 540)
  assert.equal(g.words_per_minute, 180)
  assert.equal(enrichScriptBody({ topic: 'x', duration_id: 'long_180', words_per_minute: 5000 }, 180).words_per_minute, 210)
})

test('browser store: learn then size', () => {
  const mem = new Map()
  globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)) }
  assert.equal(voicePace('charlie'), STARTING_PACE)
  assert.equal(Math.round(learnPace('charlie', 400, 160)), 150)
  assert.equal(voicePace('charlie'), 150)
  assert.equal(learnPace('charlie', 5, 2), 0)
  delete globalThis.localStorage
})

test('Shorts are not padded past their length', () => {
  assert.equal(targetSectionCount('Why cats purr', 15), 1)
  assert.equal(targetSectionCount('Why cats purr', 30), 2)
  assert.equal(targetSectionCount('Why cats purr', 60), 3)
  const w15 = targetWordsFromSeconds(15)
  assert.equal(wordsPerSection(w15, targetSectionCount('Why cats purr', 15)), w15)
  assert.equal(wordsPerSection(825, 6), 138)
  assert.equal(wordsPerSection(200, 8), 40, 'long videos keep the 40-word floor')
})

test('Japanese sentence ends count when trimming', () => {
  // Cut at the last 。 instead of leaving half a sentence (it used to only see . ! ?).
  assert.equal(trimSpokenText('最初の文です。 二番目の文です。 三番目の 途中', 3), '最初の文です。 二番目の文です。')
  assert.equal(trimSpokenText('One two three. Four five six seven eight nine.', 4), 'One two three.')
})
