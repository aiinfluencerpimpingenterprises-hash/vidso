import test from 'node:test'
import assert from 'node:assert/strict'
import { captionWordsEnough, timeCaptionWords } from '../lib/video-run.js'

const script = { full_script: Array.from({ length: 100 }, (_, i) => 'word' + i).join(' ') }

test('captions need word timings for most of the script', () => {
  assert.equal(captionWordsEnough([], script), false)
  assert.equal(captionWordsEnough(Array.from({ length: 10 }, () => ({ word: 'a' })), script), false)
  assert.equal(captionWordsEnough(Array.from({ length: 40 }, () => ({ word: 'a' })), script), true)
})

test('server videos with no word timings transcribe the narration before rendering', async () => {
  let now = 0
  const calls = []
  const io = {
    now: () => now,
    sleep: async (ms) => { now += ms },
    budgetMs: 200000,
    async call(base, method, path, body) {
      calls.push(method + ' ' + path)
      if (path === '/api/transcribe') return { job_id: 'tr1', echo: body.file_url }
      if (path === '/api/transcribe/tr1') {
        return calls.filter((c) => c.endsWith('/tr1')).length < 2
          ? { status: 'processing' }
          : { status: 'completed', words: [{ text: 'Hello', start: 0, end: 0.4 }, { text: 'there', start: 0.4, end: 0.9 }] }
      }
      throw new Error('unexpected ' + path)
    },
  }
  const run = { media: { words: [] }, script, log: [], crew: {} }
  const done = await timeCaptionWords(run, io, 'https://cdn.example/voice.mp3')
  assert.equal(done, true)
  assert.deepEqual(run.media.words.map((w) => w.word), ['Hello', 'there'])
  assert.equal(calls[0], 'POST /api/transcribe')
})

test('a failed transcription renders without captions instead of failing the video', async () => {
  const io = { now: () => 0, sleep: async () => {}, budgetMs: 1000, async call() { throw Object.assign(new Error('boom'), { status: 500 }) } }
  const run = { media: {}, script, log: [], crew: {} }
  // A server error is tried again first (one per step), then the video goes on without captions.
  for (let i = 0; i < 3; i++) assert.equal(await timeCaptionWords(run, io, 'https://cdn.example/v.mp3'), false)
  assert.equal(await timeCaptionWords(run, io, 'https://cdn.example/v.mp3'), true)
  assert.ok(run.captionsSkipped)
})
