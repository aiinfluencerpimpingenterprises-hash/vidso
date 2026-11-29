import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collapseProgress } from '../lib/progress-lines.js'

test('many progress lines from one agent become one, and it goes when the agent is done', () => {
  const w = (agent, text, at) => ({ agent, text, at, kind: 'working' })
  const log = [
    { agent: 'script', text: 'Script ready', at: 1, kind: 'done' },
    w('agent', 'Planning 65 scenes', 2), w('agent', 'Drawing scene 8 of 65', 3), w('agent', 'Drawing scene 16 of 65', 4),
    w('thumbnail', 'Drawing 3 different ideas', 5),
    w('agent', 'Drawing scene 65 of 65', 6), w('agent', 'Joining the scenes (1 of 2)', 7),
    { agent: 'agent', text: 'Scenes ready', at: 8, kind: 'done' },
    w('editor', 'Cutting the video', 9),
  ]
  const out = collapseProgress(log)
  assert.deepEqual(out.map((e) => e.text), ['Script ready', 'Drawing scene 16 of 65', 'Drawing 3 different ideas', 'Scenes ready', 'Cutting the video'])
  assert.equal(out[1].at, 2) // the line keeps its place in the chat
  assert.deepEqual(collapseProgress(null), [])
})
