import test from 'node:test'
import assert from 'node:assert/strict'
import { improveScriptRetention } from '../lib/retention-fix.js'
import { checkRetention } from '../lib/retention-check.js'

const filler = (n, w = 'and then the story moves along slowly') => Array.from({ length: n }, () => w).join(' ') + '.'
const weak = {
  title: 'The Heist Nobody Solved',
  sections: [
    { id: 's0', heading: 'Intro', text: 'Hey guys, welcome back to the channel. In this video we will talk about a heist. ' + filler(12) },
    { id: 's1', heading: 'Part 2', text: filler(30) },
    { id: 's2', heading: 'Ending', text: filler(20) + ' Thanks for watching, see you next time.' },
  ],
}

test('weak parts are rewritten before narration and the score goes up', async () => {
  const before = checkRetention(weak).score
  const asked = []
  const out = await improveScriptRetention(weak, {
    rewrite: async (sec, note, target) => {
      asked.push(sec.id)
      // A rewrite that follows the advice: concrete opening, a turn, no wrap-up.
      const good = 'On March 18, 1990, two men dressed as police walked into the Gardner Museum. But nobody ever found the paintings. Here is the part that still makes no sense. '
      return (good + filler(Math.max(1, Math.floor((target - 30) / 10)), 'the guards were tied up in the basement for hours')).trim()
    },
  })
  assert.ok(asked.length >= 1)
  assert.equal(out.before, before)
  assert.ok(out.after > out.before, `score ${out.before} -> ${out.after}`)
  assert.ok(out.fixed >= 1)
  assert.match(out.script.full_script, /Gardner/)
})

test('rewrites that are far too short or long are ignored, and failures keep the original', async () => {
  const short = await improveScriptRetention(weak, { rewrite: async () => 'Too short.' })
  assert.equal(short.fixed, 0)
  assert.deepEqual(short.script.sections.map((s) => s.text), weak.sections.map((s) => s.text))
  const broken = await improveScriptRetention(weak, { rewrite: async () => { throw new Error('down') } })
  assert.equal(broken.fixed, 0)
})
