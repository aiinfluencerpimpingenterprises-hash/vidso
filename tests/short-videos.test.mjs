import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { VIDEO_LENGTHS, aspectForLength, durationPresets, isShortLength } from '../lib/entitlements.js'
import { countSpokenWords, facelessScriptPayload, isMateriallyShort, isMateriallyShortWords, scriptWordCount, targetSectionCount, targetWordsFromSeconds } from '../lib/faceless-length.js'
import { dropMiddleSentences, fitShortScript, shortWordRange, splitSentences } from '../lib/short-script.js'
import { MIN_SCRIPT_WORDS, nearestDuration, scriptProblem } from '../lib/channel-kit.js'
import { estimateVideoCredits } from '../lib/studio-credits.js'
import { effectiveLength, lengthOptions } from '../lib/agents-chat.js'
import { planScenes } from '../lib/visual-styles.js'
import { newRun, advanceRun } from '../lib/video-run.js'
import { cleanShort, runShortAgent, shortRequest } from '../lib/short-agent.js'
import { resolveDurationSpec } from '../lib/vidso-mcp.js'

const say = (n, w = 'word') => Array.from({ length: n }, (_, i) => w + i).join(' ') + '.'
const draft = { title: 'Pandora', sections: [{ id: 's1', heading: 'Hook', text: say(50) }, { id: 's2', heading: 'A', text: say(60) }, { id: 's3', heading: 'B', text: say(50) }] }

test('lengths go 15s, 30s, 45s, 60s, 90s, then 3 min, the same in every menu', () => {
  assert.deepEqual(VIDEO_LENGTHS.map((d) => d.seconds), [15, 30, 45, 60, 90, 180, 300, 510, 600])
  assert.deepEqual(lengthOptions(600).map((o) => o.id), VIDEO_LENGTHS.map((d) => d.id))
  assert.deepEqual(durationPresets('shorts', 600).map((d) => d.seconds), [15, 30, 45, 60, 90])
  assert.equal(effectiveLength('shorts_15', 600).seconds, 15)
  assert.equal(resolveDurationSpec({ duration: '15s' }).id, 'shorts_15')
  assert.equal(resolveDurationSpec({ duration: '90s' }).id, 'shorts_90')
  for (const f of ['agents-chat', 'brand-studio', 'studio-hub']) assert.match(fs.readFileSync(`lib/${f}.js`, 'utf8'), /LENGTHS = VIDEO_LENGTHS\.map/)
})

test('picking a Short makes the video tall, going back makes it wide, and a chosen shape is kept otherwise', () => {
  assert.equal(aspectForLength('long_600', 'shorts_15', '16:9'), '9:16')
  assert.equal(aspectForLength('shorts_90', 'long_180', '9:16'), '16:9')
  assert.equal(aspectForLength('shorts_15', 'shorts_90', '16:9'), '16:9')
  assert.equal(aspectForLength('long_180', 'long_600', '9:16'), '9:16')
  assert.equal(isShortLength(90), true)
  assert.equal(isShortLength(91), false)
  assert.equal(isShortLength(0), false)
})

test('a Short costs one minute credit and has its own scenes', () => {
  // 1 credit (since 2 Dec 2026) plus a 4-credit picture for each scene (one every 4 seconds).
  assert.deepEqual([15, 30, 45, 60, 90].map((seconds) => estimateVideoCredits({ seconds }).total), [1 + 4 * 4, 1 + 8 * 4, 1 + 11 * 4, 1 + 15 * 4, 1 + 23 * 4])
  const all = estimateVideoCredits({ seconds: 15, mode: 'cinematic' })
  assert.equal(all.scenes, 4)
  assert.equal(all.total, 1 + 4 * 8 + (4 + 5) * 4, 'minutes, clips, then the shots and references')
  assert.equal(estimateVideoCredits({ seconds: 15, mode: 'cinematic', style: 'collage' }).total, 1 + 4 * 8 + 4 * 4)
  assert.equal(planScenes({ text: say(41), duration: 15 }).length, 4)
})

test('a Short has few parts, even for a list, and its notes leave out the long-video rules', () => {
  assert.deepEqual([15, 30, 45, 60, 90].map((s) => targetSectionCount('10 facts about Rome', s)), [1, 2, 3, 3, 4])
  assert.equal(targetSectionCount('10 facts about Rome', 180), 10)
  const p = facelessScriptPayload({ topic: 'Pandora', aspect: '9:16', durationId: 'shorts_15', durationSeconds: 15 })
  assert.equal(p.target_words, 41)
  assert.doesNotMatch(p.brief, /First 30 seconds|Re-hooks|Last 15-20 seconds|3 minute/)
})

test('a narration a couple of seconds under is fine for a Short, but not a long way under', () => {
  assert.equal(isMateriallyShort(12.5, 15), false)
  assert.equal(isMateriallyShort(11, 15), true)
  assert.equal(isMateriallyShort(80, 90), true)
  assert.equal(isMateriallyShortWords(35, 41), false)
  assert.equal(isMateriallyShortWords(25, 41), true)
  assert.equal(isMateriallyShort(170, 180), true, 'long videos keep the 5% rule')
  assert.equal(isMateriallyShortWords(460, 495), true)
})

test('sentences keep names and initials whole, and dropping some keeps the opening and the ending', () => {
  assert.deepEqual(splitSentences('Dr. Smith left. He came back at 3.5 degrees! "Why?" she asked.'), ['Dr. Smith left.', 'He came back at 3.5 degrees!', '"Why?"', 'she asked.'])
  assert.deepEqual(splitSentences('これは一つ。これは二つ。'), ['これは一つ。', 'これは二つ。'])
  const text = 'The opening line is here. ' + say(12, 'a') + ' ' + say(20, 'b') + ' The payoff lands here.'
  const out = dropMiddleSentences(text, 25)
  assert.match(out, /^The opening line is here\./)
  assert.match(out, /The payoff lands here\.$/)
  assert.ok(countSpokenWords(out) <= 25)
})

test('a long draft is rewritten into one complete Short, at the size the writer copies', async () => {
  const calls = []
  const out = await fitShortScript(draft, { topic: 'Why Pandora opened the jar', seconds: 15, targetWords: 41, sections: 1, rewrite: async (b) => { calls.push(b); return say(40) } })
  assert.equal(scriptWordCount(out), 40)
  assert.equal(out.sections.length, 1)
  assert.equal(out.full_script, out.sections[0].text)
  assert.equal(calls.length, 1)
  assert.deepEqual({ ...calls[0], draft: countSpokenWords(calls[0].draft) }, { topic: 'Why Pandora opened the jar', seconds: 15, words: 41, min_ratio: 0.9, draft: 160, previous: '' })
  assert.equal(draft.sections.length, 3, 'the draft itself is not changed')
})

test('one that is still too long is asked for again, then loses whole sentences, never half of one', async () => {
  const tries = []
  const long = 'A shocking start. ' + say(20, 'a') + ' ' + say(22, 'b') + ' ' + say(9, 'c') + ' The payoff.'
  const out = await fitShortScript(draft, { topic: 'x', seconds: 15, targetWords: 41, rewrite: async (b) => { tries.push(b.previous); return long } })
  assert.deepEqual(tries, ['', long, long], 'each new try sees the best one so far')
  assert.ok(scriptWordCount(out) <= shortWordRange(41).high)
  assert.match(out.full_script, /^A shocking start\./)
  assert.match(out.full_script, /The payoff\.$/)
})

test('a draft that fits is kept, and a failed or cut-off rewrite never loses the story', async () => {
  const fits = { sections: [{ id: 's1', heading: 'H', text: say(40) }] }
  assert.equal(await fitShortScript(fits, { seconds: 15, targetWords: 41, rewrite: async () => assert.fail('no rewrite needed') }), fits)
  // After a narration came out short, the same script has to change.
  let asked = 0
  await fitShortScript({ sections: [{ id: 's1', text: say(44) }] }, { seconds: 15, targetWords: 48, minRatio: 0.97, rewrite: async () => { asked++; return say(48) } })
  assert.equal(asked, 1)
  for (const bad of [async () => '', async () => 'Too short.', async () => { throw new Error('busy') }]) {
    const out = await fitShortScript(draft, { seconds: 90, targetWords: 248, sections: 4, rewrite: bad })
    assert.equal(scriptWordCount(out), 160)
    assert.match(out.full_script, /\.$/)
  }
})

test('a longer Short keeps parts that can be edited, in order and with nothing lost', async () => {
  const text = Array.from({ length: 10 }, (_, i) => say(16, 's' + i + 'w')).join(' ')
  const tiny = { sections: [{ id: 's1', text: say(60) }] }
  const out = await fitShortScript(tiny, { seconds: 60, targetWords: 165, sections: 3, rewrite: async () => text })
  assert.deepEqual(out.sections.map((s) => s.heading), ['Hook', 'Story', 'Payoff'])
  assert.equal(out.sections.map((s) => s.text).join(' '), text)
  assert.ok(out.sections.every((s) => countSpokenWords(s.text) >= 40))
})

test('a video made on the server fits its Short script once, then goes on without the long-video rewrites', async () => {
  const run = newRun({ id: 'short1', owner: 'u', settings: { topic: 'Why Pandora opened the jar', durationId: 'shorts_15', durationSeconds: 15, aspect: '9:16', voiceId: 'v1' } })
  const paths = []
  const io = {
    now: () => Date.now(), sleep: async () => {}, budgetMs: 1000,
    call: async (_, __, path) => {
      paths.push(path)
      if (path === '/api/faceless/script') return JSON.parse(JSON.stringify(draft))
      if (path === '/api/youtube/short') return { text: say(40) }
      return {}
    },
  }
  for (let k = 0; k < 8 && run.stage !== 'media'; k++) await advanceRun(run, io)
  assert.equal(run.stage, 'media')
  assert.equal(scriptWordCount(run.script), 40)
  assert.equal(paths.filter((p) => p === '/api/youtube/short').length, 1)
  assert.equal(paths.filter((p) => p === '/api/faceless/script/section').length, 0)
  assert.equal(paths.filter((p) => p === '/api/faceless/script').length, 1)
})

test('a pasted script can be as short as a 15 second video, and gets the nearest length', () => {
  assert.equal(MIN_SCRIPT_WORDS, 30)
  assert.match(scriptProblem({ words: 29 }), /at least 30 words/)
  assert.equal(scriptProblem({ words: 30, seconds: 11 }), '')
  assert.equal(nearestDuration(14).id, 'shorts_15')
  assert.equal(nearestDuration(88).id, 'shorts_90')
  assert.equal(nearestDuration(200).id, 'long_180')
  assert.equal(targetWordsFromSeconds(15), 41)
})

test('the dashboard picks the format with the length, and custom minutes stay minutes after a Short', () => {
  const src = fs.readFileSync('dashboard/index.html', 'utf8')
  assert.match(src, /window\.fvSetDuration = \(id\) => \{\s+fvFormatFor\(id\)/)
  assert.match(src, /if \(unit === 'min'\) \{/)
  const hub = fs.readFileSync('lib/studio-hub.js', 'utf8')
  assert.equal((hub.match(/fvApplyCustomDuration'/g) || []).length, (hub.match(/fvApplyCustomDuration'[^\n]*'min'\)/g) || []).length)
})

test('a run that has to stop and carry on later is not swallowed by the Shorts writer', async () => {
  const halt = new Error('time is up')
  await assert.rejects(fitShortScript(draft, { seconds: 15, targetWords: 41, rewrite: async () => { throw halt }, stop: (e) => e === halt }), /time is up/)
})

test('the Shorts writer only writes Shorts, whatever a page sends', async () => {
  const ok = { topic: 'Pandora', draft: 'She opened it.', seconds: 15, words: 41 }
  assert.deepEqual([shortRequest(ok).low, shortRequest(ok).high], [37, 43])
  for (const seconds of [0, 5, 91, 600, 'x', undefined]) assert.ok(shortRequest({ ...ok, seconds }).error, String(seconds))
  assert.ok(shortRequest({ ...ok, draft: '' }).error)
  assert.ok(shortRequest({ ...ok, topic: ' ' }).error)
  assert.ok(shortRequest({ ...ok, words: 100000 }).high < 60, 'never more words than fit in the time')
  assert.ok(shortRequest({ ...ok, words: 1 }).low >= 27)
  assert.equal(shortRequest({ ...ok, draft: 'a'.repeat(9000), previous: 'b'.repeat(9000), topic: 'c'.repeat(900) }).draft.length, 4000)
  await assert.rejects(runShortAgent({ body: { ...ok, seconds: 600 }, falKey: 'k', fetchImpl: () => assert.fail('nothing is sent') }), (e) => e.status === 400)
  await assert.rejects(runShortAgent({ body: ok, falKey: '' }), /not configured/)
})

test('the Shorts writer falls back to a second model and returns only spoken words', async () => {
  const models = []
  const out = await runShortAgent({ body: { topic: 'P', draft: 'D.', seconds: 15, words: 41 }, falKey: 'k', fetchImpl: async (_, o) => {
    const b = JSON.parse(o.body); models.push(b.model)
    assert.match(b.prompt, /between 37 and 43 words/)
    return models.length === 1 ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ output: 'Narration: "She opened it. Hope stayed."' }) }
  } })
  assert.equal(models.length, 2)
  assert.equal(out.text, 'She opened it. Hope stayed.')
  assert.equal(cleanShort('```\n**Script:** Hello there.\n```'), 'Hello there.')
  assert.equal(cleanShort('"Why?" she asked. "No," he said.'), '"Why?" she asked. "No," he said.')
})

test('the Shorts route needs a signed-in user with a plan, like the other writers', () => {
  const src = fs.readFileSync('api/youtube/[...path].js', 'utf8')
  assert.ok(src.indexOf("sub === 'short' && req.method") > src.indexOf("if (!plan.ok && sub !== 'status')"))
})

test('the Shorts writer asks for a hook, the usual belief, a "But" twist and a payoff that answers the hook', async () => {
  const { shortScriptPrompt } = await import('../lib/short-script.js')
  const p = shortScriptPrompt({ topic: 'What happens if you swallow gum', seconds: 30, low: 60, high: 79, draft: 'Gum is not digested.' })
  const at = (s) => p.indexOf(s)
  for (const s of ['Hook:', 'Belief:', 'Twist:', 'How:', 'Payoff:']) assert.ok(at(s) > 0, s)
  assert.ok(at('Hook:') < at('Belief:') && at('Belief:') < at('Twist:') && at('Twist:') < at('How:') && at('How:') < at('Payoff:'))
  assert.match(p, /starts with "But"/)
  assert.match(p, /answers the hook/)
  assert.match(p, /no common belief/) // stories and lists aren't forced into a myth to correct
})
