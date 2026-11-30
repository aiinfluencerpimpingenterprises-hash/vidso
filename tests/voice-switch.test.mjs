import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { VOICE_SWITCH, SWITCH_FROM, VOICES_END, SWITCH_NOW, channelSwitches, currentVoiceId, offeredVoices, replacementFor, replacesName, withNewVoices } from '../lib/voice-switch.js'
import { bestForIds, bestVoice, rankVoices } from '../lib/genre-kit.js'
import { pickDefaultVoiceId } from '../lib/studio-voice.js'

const row = (n) => VOICE_SWITCH.find((x) => x.oldName === n)
const old = (n) => ({ id: row(n).oldId, name: n, category: 'premade' })
const next = (n) => ({ id: row(n).newId, name: row(n).newName, category: 'professional' })
const before = { now: SWITCH_FROM - 1 }
const after = { now: SWITCH_FROM }

test('19 voices, every id once, and the early switch is off until a real video is checked', () => {
  assert.equal(VOICE_SWITCH.length, 19)
  assert.equal(new Set(VOICE_SWITCH.flatMap((x) => [x.oldId, x.newId])).size, 38)
  for (const x of VOICE_SWITCH) for (const id of [x.oldId, x.newId]) assert.match(id, /^[A-Za-z0-9]{20}$/)
  assert.equal(SWITCH_NOW, false)
  assert.ok(SWITCH_FROM < Date.UTC(2026, 11, 31))
})

test('a voice only moves when its replacement is listed, and it is time or the old one is gone', () => {
  const id = row('Brian').oldId; const to = row('Brian').newId
  assert.equal(currentVoiceId(id, [old('Brian')], after), id) // nothing to move to
  assert.equal(currentVoiceId(id, [], after), id)
  assert.equal(currentVoiceId(id, [old('Brian'), next('Brian')], before), id)
  assert.equal(currentVoiceId(id, [old('Brian'), next('Brian')], after), to)
  assert.equal(currentVoiceId(id, [next('Brian')], before), to)
  assert.equal(currentVoiceId(id, [old('Brian'), next('Brian')], { ...before, force: true }), to)
  assert.equal(currentVoiceId('my-clone', [next('Brian')], after), 'my-clone')
  assert.equal(currentVoiceId('', [next('Brian')], after), '')
})

test('a replacement saved under another id is found by its full name, and the old Callum is never taken for the new one', () => {
  const own = { id: 'own1', name: 'Sawyer - Midnight Storyteller', category: 'professional' }
  assert.equal(replacementFor(row('Brian').oldId, [own]), own)
  const oldCallum = { id: row('Callum').oldId, name: 'Callum - Husky Trickster', category: 'premade' }
  assert.equal(replacementFor(row('Callum').oldId, [oldCallum]), null)
  assert.equal(replacesName(oldCallum), '')
  assert.equal(replacementFor(row('Brian').oldId, [{ id: 'x', name: 'Sawyer' }]), null)
})

test('old voices stay on offer until they are replaced; channels move with them', () => {
  const list = [old('Brian'), next('Brian'), old('Lily'), { id: 'adam', name: 'Adam' }]
  assert.equal(offeredVoices(list, before).length, 4)
  assert.deepEqual(offeredVoices(list, after).map((v) => v.id), [row('Brian').newId, row('Lily').oldId, 'adam'])
  const channels = [{ id: 'a', voiceId: row('Brian').oldId }, { id: 'b', voiceId: row('Lily').oldId }, { id: 'c', voiceId: '' }, { id: 'd', voiceId: 'adam' }]
  assert.deepEqual(channelSwitches(channels, list, before), [])
  assert.deepEqual(channelSwitches(channels, list, after), [{ id: 'a', voiceId: row('Brian').newId, voiceLabel: 'Sawyer' }])
})

test('a new voice is recommended in place of the old one, but not while the old one is still offered', () => {
  assert.equal(bestVoice([next('Roger'), next('Brian')], 'story').id, row('Brian').newId)
  assert.equal(rankVoices([next('Brian'), old('George')], 'story')[0].id, row('Brian').newId)
  assert.equal(rankVoices([next('Brian'), old('Brian'), old('George')], 'story')[0].id, row('Brian').oldId)
  // The new Callum shares the old one's name, and "husky" suits mystery: still not suggested beside the old one.
  const app = [old('Bill'), old('Brian'), old('Callum'), { id: row('Callum').newId, name: 'Callum', desc: 'Husky Trickster', category: 'library' }]
  assert.equal(rankVoices(app, 'mystery').at(-1).id, row('Callum').newId)
  assert.ok(!bestForIds(app, 'mystery').includes(row('Callum').newId))
  // The app's own list splits the name in two.
  assert.equal(replacesName({ id: 'own1', name: 'Sawyer', desc: 'Midnight Storyteller', category: 'professional' }), 'Brian')
})

test('the server picks the replacement for a saved old voice', () => {
  assert.equal(pickDefaultVoiceId([{ id: 'adam' }, next('Brian')], row('Brian').oldId), row('Brian').newId)
  assert.equal(pickDefaultVoiceId([{ id: 'adam' }], 'missing'), 'adam')
})

test('the new voices are added to the list, each with a sample, and never twice', () => {
  const all = withNewVoices([old('Brian'), old('Callum')])
  assert.equal(all.length, 21)
  for (const v of all.slice(2)) {
    assert.equal(v.preview_url, `https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/voices/${v.id}.mp3`, 'a full link, with nothing added in front')
    assert.ok(fs.statSync(new URL(`../home/voices/${v.id}.mp3`, import.meta.url)).size > 20000, v.name)
  }
  const own = { id: 'own1', name: 'Sawyer - Midnight Storyteller', category: 'professional' }
  const mixed = withNewVoices({ voices: [own, next('Lily')], plan: 'x' })
  assert.equal(mixed.plan, 'x')
  assert.equal(mixed.voices.length, 19)
  assert.equal(mixed.voices.filter((v) => /Sawyer/.test(v.name)).length, 1)
  assert.equal(withNewVoices(withNewVoices([])).length, 19)
  assert.deepEqual(withNewVoices({ error: 'no' }), { error: 'no' })
  // Added by us, not by Railway: channels still wait for the date while their old voice is listed.
  assert.equal(currentVoiceId(row('Brian').oldId, all, before), row('Brian').oldId)
  assert.equal(currentVoiceId(row('Brian').oldId, all, after), row('Brian').oldId) // ours: not before the old one ends
  assert.equal(currentVoiceId(row('Brian').oldId, all, { now: VOICES_END }), row('Brian').newId)
  assert.equal(currentVoiceId(row('Brian').oldId, all, { ...before, force: true }), row('Brian').newId)
  assert.equal(currentVoiceId(row('Brian').oldId, withNewVoices([old('Brian'), next('Brian')]), after), row('Brian').newId) // Railway lists it
  assert.equal(currentVoiceId(row('Lily').oldId, all, before), row('Lily').newId) // Railway dropped it early
})

test('api.js, which the whole app loads, parses and adds the new voices', async () => {
  const { spawnSync } = await import('node:child_process')
  const src = fs.readFileSync(new URL('../api.js', import.meta.url), 'utf8')
  const r = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(src, /tts\/voices'[^\n]*withNewVoices/)
})
