import test from 'node:test'
import assert from 'node:assert/strict'
import { youtubeVideoId, videoPictures, parseLook, sentenceCut, lookPrompt } from '../lib/look-match.js'
import { sceneImagePrompt } from '../lib/visual-styles.js'

test('video ids come out of every kind of YouTube link', () => {
  assert.equal(youtubeVideoId('https://www.youtube.com/watch?v=Q3qLo_kGi10'), 'Q3qLo_kGi10')
  assert.equal(youtubeVideoId('https://youtu.be/Q3qLo_kGi10?t=4'), 'Q3qLo_kGi10')
  assert.equal(youtubeVideoId('https://www.youtube.com/shorts/Q3qLo_kGi10'), 'Q3qLo_kGi10')
  assert.equal(youtubeVideoId('https://www.youtube.com/@schooloflife'), '')
})

test('the frames from inside the video come before the thumbnail', () => {
  const p = videoPictures('Q3qLo_kGi10')
  assert.deepEqual(p.frames.map((u) => u.split('/').pop()), ['hq1.jpg', 'hq2.jpg', 'hq3.jpg'])
  assert.match(p.thumb, /hqdefault\.jpg$/)
  assert.deepEqual(videoPictures('bad'), { frames: [], thumb: '' })
  assert.match(lookPrompt({ frames: 3 }), /last image is its thumbnail/)
})

test('the answer keeps only a known style and clean text', () => {
  assert.deepEqual(parseLook('```json {"style":"flat","look":"Flat vector, earthy palette.","thumb":"Big white text left."} ```'), { style: 'flat', look: 'Flat vector, earthy palette.', thumb: 'Big white text left.' })
  assert.equal(parseLook('{"style":"made-up","look":"Pencil sketch."}').style, '')
  assert.equal(parseLook('no json'), null)
  assert.equal(sentenceCut('A short one.', 50), 'A short one.')
  assert.ok(sentenceCut('First sentence here. Second sentence goes on and on.', 30).endsWith('here.'))
})

test('a copied look leads the scene prompt, the picked style backs it up', () => {
  const p = sceneImagePrompt({ scene: 'A man on a bench', style: 'flat', look: 'Flat vector with an earthy palette and grain' })
  assert.ok(p.startsWith('Flat vector with an earthy palette and grain.'))
  assert.match(p, /In the spirit of:/)
  assert.ok(!/In the spirit of/.test(sceneImagePrompt({ scene: 'A man', style: 'flat' })))
})
