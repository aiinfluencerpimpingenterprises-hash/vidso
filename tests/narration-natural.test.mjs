import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { checkRetention, sentences, words } from '../lib/retention-check.js'
import { narrationTells } from '../lib/narration-tells.js'
import { improveScriptRetention } from '../lib/retention-fix.js'
import { pickScriptFormat } from '../lib/script-formats.js'
import { RAILWAY_USES_SPEED, paceFor, recordPace } from '../lib/voice-pace.js'
import { voiceSettingsFor } from '../lib/genre-kit.js'

const CHOPPY = 'Pandora was given a box. She was told one thing. Never open it. It explains why we suffer. It shows how the gods think. It\'s about control. She lifted the lid. Everything changed. It is a reminder of our limits.'
const TOLD = 'On the morning of her wedding, Pandora was handed a sealed jar, and the messenger gave her only one instruction. She set it in the corner of the room and tried to leave it alone, but every night she found herself staring at the lid. Her husband had been warned about gifts from Zeus, and he had taken this one anyway. One evening she knelt beside the jar, broke the seal with her thumb, and lifted the lid. Something brushed past her hand in the dark, and then something else. By the time she understood what she had let out, it was already over the rooftops.'
const spoken = (sections) => checkRetention({ sections }).checks.find((c) => c.id === 'spoken')

test('choppy, explaining scripts are flagged in every part; a story told in flowing sentences is not', () => {
  const bad = spoken([{ text: CHOPPY }, { text: TOLD }, { text: CHOPPY }])
  assert.equal(bad.status, 'fix')
  assert.deepEqual([...bad.parts].sort(), [0, 2])
  assert.ok(bad.note.length < 260) // the rewrite request may have a short limit
  assert.equal(spoken([{ text: TOLD }]).status, 'good')
})

test('ordinary lines about people, places or facts are not called essay lines', () => {
  const plain = 'He was not tired, and he walked on. It was about midnight when the ship left. It was about 200 miles from home. That was all they found. The letters were about the war. It is not known who sent them. This was the last ship to leave the port that winter. It shone in the dark water for a moment.'
  const list = sentences(TOLD + ' ' + plain).map((text) => ({ text, words: words(text).length, part: 0 }))
  assert.equal(narrationTells(list).stock, 0)
})

test('flowing sentences are fine, and long-sentence fixes never ask for choppy lines', () => {
  const long = 'She carried the jar down the hill in both hands, past the well and the empty market, until she reached the gate where her husband was waiting.'
  assert.equal(checkRetention({ sections: [{ text: [long, long, long, long].join(' ') }] }).checks.find((c) => c.id === 'pace').status, 'good')
  assert.doesNotMatch(fs.readFileSync(new URL('../lib/retention-check.js', import.meta.url), 'utf8'), /no sentence over 25 words/)
})

test('robotic writing is rewritten even when the rest of the script scores well', async () => {
  const asked = []
  const script = { title: '', sections: [{ text: CHOPPY }, { text: CHOPPY }] }
  await improveScriptRetention(script, { goal: 0, rounds: 1, rewrite: async (sec, note) => { asked.push(note); return '' } })
  assert.equal(asked.length, 2)
  assert.match(asked[0], /told, not read out/)
})

test('myths use the story format', () => {
  assert.equal(pickScriptFormat('Why Greek Gods Designed Pandora to Open the Box').id, 'legend')
  assert.notEqual(pickScriptFormat('How Inflation Quietly Takes Your Money').id, 'legend')
})

test('a slower narrator gets a shorter script, and each speed learns its own pace', () => {
  assert.equal(paceFor({}, 'george'), 165)
  assert.equal(paceFor({}, 'george', 0.88, true), 145)
  const st = recordPace({}, 'george', 372, 180, 0.88, true) // 124 a minute
  assert.equal(paceFor(st, 'george', 0.88, true), 124)
  assert.equal(paceFor(st, 'george', 1, true), 165)
  assert.equal(voiceSettingsFor('history').speed, 0.88)
})

test('videos made on the server use the settings that suit the channel', () => {
  const html = fs.readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  const body = html.slice(html.indexOf('function fvServerRunSettings('), html.indexOf('function fvServerRunSettings(') + 1800)
  assert.match(body, /voiceSettingsPayload\(fvCurrentVoiceSettings\(\)\)/)
})

test('while Railway records at normal speed, scripts are sized for normal speed', () => {
  assert.equal(RAILWAY_USES_SPEED, false)
  assert.equal(paceFor({}, 'george', 0.88), 165)
  const st = recordPace({}, 'george', 462, 180, 0.88) // 154 a minute
  assert.deepEqual(Object.keys(st), ['george'])
  assert.equal(paceFor(st, 'george', 0.88), 154)
})
