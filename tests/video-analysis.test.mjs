import test from 'node:test'
import assert from 'node:assert/strict'
import { jsonAfter, parseWatchPage, compareToChannel, parseSrt, transcriptParts, transcriptForModel, measureWords, analysisPrompt, parseAnalysis, overallScore, attentionCurve, band, runVideoAnalysis } from '../lib/video-analysis.js'

const DAY = 86400000
const page = (extra = {}) => `<html><script>var ytInitialPlayerResponse = ${JSON.stringify({
  videoDetails: { videoId: 'abcdefghijk', title: 'The Heist "Nobody" Solved {1990}', lengthSeconds: '612', viewCount: '48213', author: 'Lore Vault', channelId: 'UC' + 'a'.repeat(22), shortDescription: 'A story.', keywords: ['heist'] },
  microformat: { playerMicroformatRenderer: { publishDate: '2026-11-01T10:00:00-07:00', category: 'Education', likeCount: '901' } },
  ...extra,
})};var meta = 1;</script><script>var ytInitialData = {"x":{"subscriberCountText":{"accessibility":{"accessibilityData":{"label":"1.2 million"}},"simpleText":"1.2M subscribers"}}};</script></html>`

test('the video page gives title, length, views and channel, braces and quotes in the title included', () => {
  const f = parseWatchPage(page())
  assert.equal(f.title, 'The Heist "Nobody" Solved {1990}')
  assert.equal(f.seconds, 612)
  assert.equal(f.views, 48213)
  assert.equal(f.likes, 901)
  assert.equal(f.subs, 1200000)
  assert.equal(f.channelId.length, 24)
  assert.equal(parseWatchPage('<html>consent wall</html>'), null)
  assert.equal(jsonAfter('x = {"a":"}"}; y', 'x').a, '}')
})

test('a video is compared with what its channel usually gets at that age', () => {
  const now = Date.parse('2026-11-29T00:00:00Z')
  const feed = [1000, 1200, 800, 1100, 900].map((views, i) => ({ id: 'v' + i, views, published: now - (20 + i * 7) * DAY }))
  const c = compareToChannel({ id: 'me', views: 5000, published: new Date(now - 40 * DAY).toISOString() }, feed, now)
  assert.equal(c.usual, 1000)
  assert.equal(c.multiple, 5)
  assert.equal(compareToChannel({ id: 'me', views: 5000, published: '' }, feed, now), null)
  assert.equal(compareToChannel({ id: 'me', views: 5000, published: new Date(now).toISOString() }, feed.slice(0, 2), now), null)
})

const SRT = `1
00:00:00,176 --> 00:00:04,000
On March 18, 1990, two men dressed as police walked into a museum.

2
00:00:04,000 --> 00:00:09,500
But nobody ever found the paintings. Here is the part that makes no sense.

3
00:01:10,000 --> 00:01:15,000
The guards were tied up in the basement for hours.
`

test('captions become timed lines, parts by the minute and a short text for the model', () => {
  const lines = parseSrt(SRT)
  assert.equal(lines.length, 3)
  assert.equal(lines[2].at, 70)
  assert.deepEqual(transcriptParts(lines).map((p) => p.heading), ['0:00', '1:10'])
  const long = Array.from({ length: 900 }, (_, i) => ({ at: i * 4, end: i * 4 + 4, text: 'and then the story moves along slowly for a while longer' }))
  const t = transcriptForModel(long, 6000)
  assert.ok(t.text.length <= 6000)
  assert.ok(t.thinned)
  assert.match(t.text, /^\[0:00\]/)
  assert.match(t.text.split('\n').pop(), /^\[(4\d|5\d):\d\d\]/) // still reaches the end of an hour-long video
  const m = measureWords(lines, { title: 'The Heist Nobody Solved', seconds: 75 })
  assert.ok(m.wpm > 0 && m.words > 20)
  assert.equal(m.firstWordAt, 0.2)
  assert.ok(m.check.checks.some((c) => c.id === 'hook'))
  assert.equal(measureWords([], {}), null)
})

test('the brief leaves hook and pacing out when the words could not be read', () => {
  const withWords = analysisPrompt({ facts: { title: 'T', seconds: 75 }, transcript: '[0:00] Hi', frames: 3 })
  assert.match(withWords, /"hook"/)
  const without = analysisPrompt({ facts: { title: 'T' } })
  assert.doesNotMatch(without, /"hook"/)
  assert.match(without, /could not be read/)
})

test('the answer is made safe: scores clamped, moments inside the video, dashes removed', () => {
  const raw = 'Here you go:\n```json\n' + JSON.stringify({
    title: { score: 140, why: 'Clear — but long.', fix: 'Cut it.' },
    thumbnail: { score: '62', why: 'Busy.', fix: 'One subject.' },
    hook: { score: 30, why: 'Greeting first.', fix: 'Open on the heist.' },
    pacing: { score: 55, why: 'Slow middle.', fix: 'Trim 3:00 to 4:00.' },
    moments: [{ at: '9:59', kind: 'drop', note: 'Outside the video' }, { at: '1:05', kind: 'drop', note: 'Long recap' }, { at: 12, kind: 'strong', note: 'The reveal' }, { at: 'soon', note: 'x' }],
    titles: ['"A better one"', '', 'Another'],
    summary: 'The hook is slow.',
  }) + '\n```'
  const a = parseAnalysis(raw, { seconds: 300 })
  assert.equal(a.areas.title.score, 100)
  assert.equal(a.areas.title.why, 'Clear, but long.')
  assert.equal(a.areas.thumbnail.score, 62)
  assert.deepEqual(a.moments.map((m) => m.at), [12, 65])
  assert.deepEqual(a.titles, ['A better one', 'Another'])
  assert.equal(overallScore(a.areas), Math.round((100 * 25 + 62 * 25 + 30 * 30 + 55 * 20) / 100))
  const noWords = parseAnalysis(raw, { seconds: 300, words: false })
  assert.equal(noWords.areas.hook, undefined)
  assert.equal(noWords.moments.length, 0)
  assert.equal(parseAnalysis('no json here'), null)
  assert.equal(band(81), 'strong')
  assert.equal(band(44), 'weak')
})

test('the attention line only falls, a weak hook loses more early, and a drop moment shows', () => {
  const strong = attentionCurve({ seconds: 600, hook: 90, pacing: 80 })
  const weak = attentionCurve({ seconds: 600, hook: 20, pacing: 80 })
  assert.equal(strong[0].v, 100)
  for (let i = 1; i < strong.length; i++) assert.ok(strong[i].v <= strong[i - 1].v)
  assert.ok(weak[5].v < strong[5].v - 15)
  const dip = attentionCurve({ seconds: 600, hook: 90, pacing: 80, moments: [{ at: 300, kind: 'drop', note: 'x' }] })
  assert.ok(dip[59].v < strong[59].v)
})

test('a video is analyzed end to end with the page, the feed, the pictures and the model', async () => {
  const now = Date.parse('2026-11-29T00:00:00Z')
  const calls = []
  const feed = '<feed><author><name>Lore Vault</name></author>' + [900, 1000, 1100, 1000, 950].map((v, i) => `<entry><yt:videoId>vid${i}xxxxxxx</yt:videoId><title>t</title><published>${new Date(now - (30 + i * 7) * DAY).toISOString()}</published><media:statistics views="${v}"/></entry>`).join('') + '</feed>'
  const fetchImpl = async (u, o = {}) => {
    calls.push(u)
    if (u.includes('/watch?v=')) return { ok: true, text: async () => page() }
    if (u.includes('/feeds/')) return { ok: true, text: async () => feed }
    if (u.includes('i.ytimg.com')) return { ok: !u.includes('maxres') }
    if (u.includes('fal.run')) {
      const b = JSON.parse(o.body)
      assert.equal(b.image_urls.length, 4)
      assert.match(b.image_urls[0], /sddefault/)
      assert.match(b.prompt, /\[0:00\] On March 18/)
      return { ok: true, json: async () => ({ output: JSON.stringify({ title: { score: 70, why: 'a', fix: 'b' }, thumbnail: { score: 60, why: 'a', fix: 'b' }, hook: { score: 80, why: 'a', fix: 'b' }, pacing: { score: 50, why: 'a', fix: 'b' }, moments: [{ at: '1:10', kind: 'drop', note: 'Slow' }], titles: ['One', 'Two', 'Three'], summary: 'Fine.' }) }) }
    }
    return { ok: false }
  }
  const out = await runVideoAnalysis({ url: 'https://youtu.be/abcdefghijk', transcript: SRT, falKey: 'k', fetchImpl, now })
  assert.equal(out.video.title, 'The Heist "Nobody" Solved {1990}')
  assert.equal(out.compare.usual, 1000)
  assert.deepEqual(out.areas.map((a) => a.id), ['title', 'thumbnail', 'hook', 'pacing'])
  assert.equal(out.score, Math.round((70 * 25 + 60 * 25 + 80 * 30 + 50 * 20) / 100))
  assert.equal(out.moments[0].at, 70)
  assert.equal(out.curve.length, 60)
  await assert.rejects(() => runVideoAnalysis({ url: 'https://example.com/x', falKey: 'k', fetchImpl }), /not a YouTube/)
})
