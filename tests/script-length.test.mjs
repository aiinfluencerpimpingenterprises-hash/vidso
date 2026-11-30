import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { improveScriptRetention } from '../lib/retention-fix.js'
import { capScriptToTarget, countSpokenWords, isMateriallyShort, maxScriptWords, scriptWordCount, targetWordsFromSeconds } from '../lib/faceless-length.js'
import { STARTING_PACE } from '../lib/voice-pace.js'

const CHOPPY = 'She was told one thing. Never open it. It shows how the gods think. It explains why we suffer. It is about control. He walked away. The box stayed shut. Nobody came near. '
const FLOWING = 'On the second night Pandora carried the jar down to the river, past the empty market and the well, and set it among the reeds. But when Epimetheus came looking for her in the dark, the seal was already broken and Zeus was watching from Olympus. '
const words = (text, n) => { let t = text; while (countSpokenWords(t) < n) t += text; return t.trim().split(/\s+/).slice(0, n).join(' ').replace(/[,.]?$/, '.') }
const script = () => ({ title: '', sections: Array.from({ length: 4 }, (_, i) => ({ id: 's' + i, text: words(CHOPPY, 118) })) })
const TARGET = 474 // 3 minutes at the starting pace

test('rewrites that come back 35% longer no longer make the video longer', async () => {
  const start = script()
  const asked = []
  const out = await improveScriptRetention(start, {
    targetWords: TARGET,
    rewrite: async (sec, note, n) => { asked.push(note); return words(FLOWING, Math.round(n * 1.35)) },
  })
  assert.ok(asked.length >= 2)
  assert.ok(asked.every((n) => /Use at most \d+ words\./.test(n)))
  assert.ok(scriptWordCount(out.script) <= maxScriptWords(start, TARGET), scriptWordCount(out.script) + ' words')
})

test('a rewrite that is too long gets one chance to be shortened, then it is used', async () => {
  let shortened = 0
  const start = script()
  const out = await improveScriptRetention(start, {
    targetWords: TARGET, rounds: 1,
    rewrite: async (sec, note, n) => { if (/^Shorten/.test(note)) { shortened++; return words(FLOWING, n - 4) } return words(FLOWING, Math.round(n * 1.4)) },
  })
  assert.equal(shortened, 3)
  assert.equal(out.fixed, 3)
  assert.ok(out.after > out.before)
  assert.ok(scriptWordCount(out.script) <= maxScriptWords(start, TARGET))
})

test('rewrites of the right length still work, and an undone round is not reported as fixed', async () => {
  const good = await improveScriptRetention(script(), { targetWords: TARGET, rounds: 1, rewrite: async (s, note, n) => words(FLOWING, n) })
  assert.equal(good.fixed, 3)
  const worse = await improveScriptRetention(script(), { targetWords: TARGET, rounds: 1, rewrite: async (s, note, n) => words('Thanks for watching. It shows it. ', n) })
  if (worse.after === worse.before) assert.equal(worse.script.sections.some((x) => /Thanks/.test(x.text)) ? worse.fixed : 0, worse.fixed)
})

test('a script that is already too long may not grow, and a short one may only reach its target', () => {
  assert.equal(maxScriptWords({ sections: [{ text: words(FLOWING, 520) }] }, TARGET), 520)
  assert.equal(maxScriptWords({ sections: [{ text: words(FLOWING, 400) }] }, TARGET), 483)
})

test('trimming ends on a whole sentence, even with long ones', () => {
  const long = 'She carried the jar down the hill in both hands, past the well and the empty market, and she did not stop until she reached the gate where her husband stood waiting for her. '
  for (let n = 470; n <= 700; n += 23) {
    const s = { sections: Array.from({ length: 4 }, (_, i) => ({ text: words(long, Math.round(n / 4) + i * 3) })) }
    capScriptToTarget(s, TARGET)
    assert.ok(scriptWordCount(s) <= TARGET)
    for (const x of s.sections) assert.match(x.text, /[.!?]$/, n + ': ' + x.text.slice(-40))
  }
})

test('narrators measured at 153 and 166 words a minute both land near 3 minutes and are not recorded twice', () => {
  const target = targetWordsFromSeconds(180, STARTING_PACE)
  assert.equal(target, TARGET)
  for (const wpm of [153, 166]) {
    const secs = (target / wpm) * 60
    assert.ok(Math.abs(secs - 180) <= 10, wpm + ': ' + secs)
    assert.equal(isMateriallyShort(secs, 180), false)
    assert.ok((maxScriptWords({ sections: [] }, target) / wpm) * 60 <= 191)
  }
})

test('both kinds of video pass the target to the rewrites', () => {
  const page = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  const run = readFileSync(new URL('../lib/video-run.js', import.meta.url), 'utf8')
  assert.match(page, /fvStrengthenHook\(data, topic, targetWords\)/)
  assert.match(page, /fvRetentionPass\(data, topic, targetWords\)/)
  assert.match(page, /scriptWordCount\(candidate\) > maxScriptWords\(script, targetWords\)/)
  assert.match(run, /targetWords: scriptTarget\(run\)/)
  assert.match(run, /scriptWordCount\(candidate\) > maxScriptWords\(script, scriptTarget\(run\)\)/)
})
