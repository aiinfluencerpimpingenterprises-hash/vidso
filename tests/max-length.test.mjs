import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MAX_VIDEO_SECONDS, clampDurationId } from '../lib/entitlements.js'
import { evaluateLength } from '../lib/enforce.js'
import { nearestDuration, normalizeProfile, scriptEstimate, scriptProblem } from '../lib/channel-kit.js'
import { newRun } from '../lib/video-run.js'
import { resolveDurationSpec } from '../lib/vidso-mcp.js'
import { FEATURE_ROWS } from '../lib/pricing.js'

const words = (n) => Array.from({ length: n }, () => 'word').join(' ')

test('saved channels and drafts with a longer length come down to 10 minutes', () => {
  assert.equal(MAX_VIDEO_SECONDS, 600)
  assert.equal(normalizeProfile({ durationId: 'long_1800' }).durationId, 'long_600')
  assert.equal(normalizeProfile({ durationId: 'long_300' }).durationId, 'long_300')
  assert.equal(clampDurationId('long_601'), 'long_600')
  assert.equal(clampDurationId('long_420'), 'long_420')
  assert.equal(clampDurationId('shorts_45'), 'shorts_45')
  assert.equal(nearestDuration(1800).id, 'long_600')
})

test('a background video is never longer than 10 minutes, whatever it is sent', () => {
  const s = newRun({ id: 'r', owner: 'u', settings: { topic: 'x', durationId: 'long_1800', durationSeconds: 1800 } }).settings
  assert.equal(s.durationId, 'long_600')
  assert.equal(s.durationSeconds, 600)
  // A short id with a long number of seconds doesn't get round it.
  assert.equal(newRun({ id: 'r', settings: { durationId: 'long_300', durationSeconds: 5000 } }).settings.durationSeconds, 600)
  assert.equal(resolveDurationSpec({ duration_id: 'long_1800' }).seconds, 600)
  assert.equal(resolveDurationSpec({ minutes: 30 }).seconds, 600)
})

test('older plans have the 10 minute limit too', () => {
  const legacy = { plan_status: 'active', plan: 'something-old', whop_plan_id: 'plan_unknown_old' }
  assert.equal(evaluateLength({ user: legacy, durationSeconds: 601 }).ok, false)
})

test('a pasted script over 10 minutes is refused with how far to cut it', () => {
  assert.equal(scriptProblem(scriptEstimate(words(1650))), '')
  assert.equal(scriptProblem(scriptEstimate(words(1730))), '', 'reading speed leeway')
  const long = scriptEstimate(words(3300))
  assert.match(scriptProblem(long), /about 20 min.*up to 10 min.*1,650 words/)
  assert.match(long.label, /the limit is 10 min/)
  assert.match(scriptProblem(scriptEstimate(words(10))), /too short/)
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  const run = html.slice(html.indexOf('window.fvAgentsRunScript ='))
  assert.ok(run.indexOf('.over) return scriptProblem') < run.indexOf('fvClearScript'), 'refused before the current video is cleared')
})

test('the plan table says 10 minutes for every plan', () => {
  const row = FEATURE_ROWS.find((r) => r.label === 'Max video length')
  assert.deepEqual(['plus', 'pro', 'studio', 'agency'].map((t) => row[t]), ['10 min', '10 min', '10 min', '10 min'])
})

test('8 min aims for 8 and a half, keeps its name everywhere and goes to the script writer', async () => {
  const { lengthOptions, effectiveLength } = await import('../lib/agents-chat.js')
  const { LENGTHS } = await import('../lib/studio-hub.js')
  const { facelessScriptPayload } = await import('../lib/faceless-length.js')
  assert.deepEqual(lengthOptions(600).map((o) => o.label), ['15s', '30s', '45s', '60s', '90s', '3 min', '5 min', '8 min', '10 min'])
  assert.deepEqual(LENGTHS.map((l) => l[0]), lengthOptions(600).map((o) => o.id))
  const eight = effectiveLength('long_510', 600)
  assert.equal(eight.label, '8 min')
  assert.equal(eight.seconds, 510)
  assert.equal(normalizeProfile({ durationId: 'long_510' }).durationId, 'long_510')
  assert.equal(normalizeProfile({}).durationId, 'long_600', '10 minutes stays the default')
  assert.equal(resolveDurationSpec({ minutes: 8 }).id, 'long_510')
  assert.equal(resolveDurationSpec({ duration: '8 min' }).seconds, 510)
  const s = newRun({ id: 'r', settings: { durationId: 'long_510', durationSeconds: 510 } }).settings
  assert.deepEqual([s.durationId, s.durationSeconds], ['long_510', 510])
  assert.equal(facelessScriptPayload({ topic: 'Why cats purr', aspect: '16:9', durationId: 'long_510', durationSeconds: 510 }).final_target_words, 1403)
})
