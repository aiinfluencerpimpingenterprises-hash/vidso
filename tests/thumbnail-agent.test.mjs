import { test } from 'node:test'
import assert from 'node:assert/strict'
import { thumbRecipeKey, cleanThumbText, thumbnailDirectorPrompt, parseDirectorResponse,
  parseDirectorConcepts, thumbnailImagePrompt, fallbackConcept, thumbnailJudgePrompt, parseJudgeResponse } from '../lib/thumbnail-agent.js'

test('the recipe follows the topic first, then the kind of channel', () => {
  assert.equal(thumbRecipeKey({ title: 'The rise and fall of FTX', group: 'education' }), 'finance')
  assert.equal(thumbRecipeKey({ title: 'The village that vanished overnight' }), 'mystery')
  assert.equal(thumbRecipeKey({ title: 'What a black hole sounds like' }), 'science')
  assert.equal(thumbRecipeKey({ title: 'Something else', group: 'psychology' }), 'psychology')
  assert.equal(thumbRecipeKey({ title: 'Space cats', group: 'kids' }), 'kids')
})

test('thumbnail text: at most 5 words, 30 characters, never just the title again', () => {
  assert.equal(cleanThumbText('the $26 billion lie', 'FTX explained'), 'THE $26 BILLION LIE')
  assert.equal(cleanThumbText('Understand FTX Fraud', 'If You Don\'t Understand FTX, You Don\'t Understand Fraud'), '')
  assert.equal(cleanThumbText('one two three four five six', ''), 'ONE TWO THREE FOUR FIVE')
  assert.equal(cleanThumbText('none', 'x'), '')
  assert.ok(cleanThumbText('extraordinarily unbelievable consequences', '').length <= 30)
})

test('the director brief bans clutter and carries the recipe, art style and what to avoid', () => {
  const p = thumbnailDirectorPrompt({ title: 'T', artStyle: 'Stickman cartoon', recipeKey: 'psychology', avoid: 'a tired stick figure' })
  assert.match(p, /Stickman cartoon/)
  assert.match(p, /expressive character or one classical statue/)
  assert.match(p, /Never collages, icon grids, infographics/)
  assert.match(p, /Never a plain black, plain dark or empty background/)
  assert.match(p, /clearly different from the last thumbnail, which showed: a tired stick figure/)
})

test('director replies are parsed and the image prompt is a shot brief', () => {
  const c = parseDirectorResponse('Sure! {"subject":"A lone sports car in an empty garage, door open","emotion":"dread","shot":"low angle","side":"left","background":"dark garage","text":"$8 BILLION","palette":"black, red"}')
  assert.equal(c.side, 'left')
  const p = thumbnailImagePrompt({ concept: c, title: 'FTX', artStyle: 'Comic book', hasRefs: true })
  assert.match(p, /same art style/)
  assert.match(p, /sits on the left side, big and cropped tight/)
  assert.match(p, /'\$8 BILLION'.*in the right side/)
  assert.match(p, /Never a plain black, flat or empty background/)
  assert.match(p, /No arrows and no circles/)
  assert.match(p, /Nothing important in the bottom-right corner/)
  assert.doesNotMatch(p, /video length/) // it made the model draw a blank timestamp box
  assert.match(p, /no blank or white rectangles, no placeholders, no timestamps/)
  assert.match(p, /only lettering in the whole image/)
  assert.match(p, /full-bleed/)
  assert.equal(parseDirectorResponse('no json'), null)
  assert.match(thumbnailImagePrompt({ concept: fallbackConcept({ title: 'X', recipeKey: 'kids' }), title: 'X' }), /No text at all: no letters/)
})

test('the brief asks for the story moment, never a generic symbol', () => {
  const p = thumbnailDirectorPrompt({ title: 'The rise and fall of the biggest crypto scammer', recipeKey: 'finance' })
  assert.match(p, /Show the specific story moment, not a symbol/)
  assert.match(p, /no lone coins, Bitcoin logos/)
  assert.match(p, /make sense on its own/)
})

test('the judge rejects broken candidates and picks the higher score', () => {
  assert.match(thumbnailJudgePrompt({ title: 'T', text: '$8 BILLION' }), /white or blank box/)
  assert.deepEqual(parseJudgeResponse('{"scores":[0,7],"best":1,"problem":"white box"}'), { best: 1, scores: [0, 7], problem: 'white box' })
  assert.equal(parseJudgeResponse('{"scores":[8,3],"best":2}').best, 0) // trusts the scores over a wrong "best"
  assert.equal(parseJudgeResponse('nope'), null)
})

test('several ideas come back in different layouts, with the cue and accent word carried into the drawing', () => {
  const p = thumbnailDirectorPrompt({ title: 'T', count: 3 })
  assert.match(p, /Design 3 DIFFERENT thumbnails/)
  assert.match(p, /"concepts":\[/)
  const raw = JSON.stringify({ concepts: [
    { format: 'number', subject: 'A trader staring at a phone in a dark office', side: 'right', text: '$2 BILLION GONE', accent: 'gone', cue: 'none', background: 'trading floor lit teal' },
    { format: 'number', subject: 'The same trader again, different angle', side: 'left' },
    { format: 'split', subject: 'A full vault beside the same vault empty', cue: 'arrow', text: 'DAY 1 VS DAY 90' },
    { format: 'nonsense', subject: 'A lone door left open at night' },
    { subject: 'short' },
  ] })
  const list = parseDirectorConcepts(raw, 3)
  assert.deepEqual(list.map((c) => c.format), ['number', 'split', 'moment']) // one of each layout before a repeat
  const a = thumbnailImagePrompt({ concept: list[0], title: 'T' })
  assert.match(a, /'GONE' in bright yellow/)
  assert.match(a, /Setting: trading floor lit teal/)
  const b = thumbnailImagePrompt({ concept: list[1], title: 'T' })
  assert.match(b, /split down the middle/)
  assert.match(b, /One bold hand-drawn red arrow/)
  assert.match(b, /across the top/)
  assert.equal(parseDirectorConcepts('nope').length, 0)
})

test('documentary thumbnails are real colourised archive photos built from the video\'s own pictures', async () => {
  const { styleThumb, thumbnailImagePrompt, thumbnailDirectorPrompt, cleanThumbText } = await import('../lib/thumbnail-agent.js')
  const t = styleThumb('doc_footage')
  assert.ok(t && t.photo)
  const concept = { format: 'moment', subject: 'the Britannic listing in the Aegean', side: 'right', text: 'SANK IN 55 MINUTES', accent: 'SANK' }
  const p = thumbnailImagePrompt({ concept, title: 'The Britannic', look: 'doc_footage', hasRefs: true, artStyle: 'Documentary: authentic documentary photograph' })
  assert.match(p, /real archival photograph from the video/)
  assert.match(p, /genuine photograph taken at the time/)
  assert.doesNotMatch(p, /never as a photograph/)
  assert.match(p, /never neon or oversaturated/)
  assert.match(p, /white capitals/)
  assert.match(thumbnailDirectorPrompt({ title: 'The Britannic', look: 'doc_footage' }), /real archival footage/)
  // The event's own name may be on the thumbnail (TSAR BOMBA, UNABOMBER).
  assert.equal(cleanThumbText('Tsar Bomba', 'Tsar Bomba', 'doc_footage'), 'TSAR BOMBA')
  // Other looks are unchanged.
  assert.match(thumbnailImagePrompt({ concept, title: 'x', look: 'real_3d', hasRefs: true }), /same art style/)
})

test('a documentary thumbnail with a real photo keeps what is in the photo', async () => {
  const { thumbnailImagePrompt } = await import('../lib/thumbnail-agent.js')
  const concept = { format: 'moment', subject: 'an astronaut inside the dark capsule', side: 'right', text: '' }
  const p = thumbnailImagePrompt({ concept, title: 'Apollo 13', look: 'doc_footage', hasRefs: true })
  assert.match(p, /never swap them for this description/)
  assert.doesNotMatch(p, /Layout:/)
  assert.match(thumbnailImagePrompt({ concept, title: 'Apollo 13', look: 'doc_footage' }), /Layout:/)
})
