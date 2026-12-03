import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { timeCaptionWords, captionWordsEnough } from '../lib/video-run.js'

const run = () => ({ id: 'r', crew: {}, log: [], settings: {}, script: { full_script: 'one two three four five six seven eight nine ten', sections: [] }, media: { duration: 10, words: [] } })
const io = (fail) => ({ now: () => Date.now(), sleep: async () => {}, budgetMs: 1000, call: async () => { throw Object.assign(new Error(fail), { status: 400 }) } })

test('when the narration can\'t be transcribed, the captions are timed from the script instead of left out', async () => {
  const r = run()
  assert.equal(await timeCaptionWords(r, io('no'), 'https://v/1.mp3'), true)
  assert.equal(r.media.words.length, 10)
  assert.deepEqual([r.media.words[0].start, r.media.words[9].end], [0, 10])
  assert.ok(captionWordsEnough(r.media.words, r.script), 'enough for the render to draw captions')
})

test('the in-tab render times captions from the script too when nothing else worked', () => {
  const dash = fs.readFileSync('dashboard/index.html', 'utf8')
  const exp = dash.slice(dash.indexOf('window.fvStartExport = async'), dash.indexOf('const { jobId } = await api.faceless.startRender'))
  assert.match(exp, /fvToolOn\('captions'\) && fvState\.media && !fvCaptionWordsEnough\(\)/)
  assert.match(exp, /estimateWordsFromText\(/)
})
