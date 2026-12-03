import test from 'node:test'
import assert from 'node:assert/strict'
import { bandLabel, checkRetention, clock, cut, parseReviewResponse, reviewPrompt, runRetentionReview, sentences } from '../lib/retention-check.js'

const GOOD = [
  { heading: 'The night', text: 'On September 10, 2010, a Blockbuster in Anchorage stayed open past midnight. But nobody came to rent a single movie. Six years earlier, the company had 9,000 stores and a chance to buy Netflix for $50 million. Why did John Antioco say no?' },
  { heading: 'The offer', text: 'Reed Hastings flew to Dallas in 2000 with one idea. He would run Blockbuster online while Blockbuster ran the stores. The room laughed. Antioco thought the dot-com boom was ending, and in Dallas, nobody believed people would wait days for a DVD in the mail. But there was one problem with that view. Netflix had 300,000 subscribers who already did.' },
  { heading: 'The fees', text: 'Late fees made Blockbuster $800 million in 2000. That was 16 percent of its revenue. Customers hated them, and Netflix knew it. So Hastings built a service with no due dates at all. What happened next surprised even him.' },
  { heading: 'The turn', text: 'In 2004, Antioco finally killed late fees and launched Blockbuster Online. It worked. By 2006, the service had two million members. Then the board sided with activist investor Carl Icahn, and Antioco was out. His successor, Jim Keyes, cut the online push. The next part is the one nobody at Netflix expected.' },
  { heading: 'The end', text: 'Keyes bet on stores in 2008, the year streaming began. By 2010, Blockbuster owed $900 million and filed for bankruptcy. Today, one store is left, in Bend, Oregon. And the question it leaves is the one Netflix now faces.' },
]
const BAD = [
  { heading: 'Intro', text: 'Hey guys, welcome back to the channel. In this video we are going to talk about something that is really interesting and that a lot of people have wondered about for a very long time, which is the story of a company and what happened to it over the years as things changed in the world and in the market and in the way that people lived their lives.' },
  { heading: 'Body', text: Array(40).fill('The company had many stores and many customers and it was very popular for a long time because people liked going there on the weekend with their families to pick something to watch together.').join(' ') },
  { heading: 'Outro', text: 'So that is the story of how it all went wrong. Thanks for watching, and don\'t forget to like and subscribe.' },
]

test('a breakout-style script scores well, a summary-style one does not', () => {
  const good = checkRetention({ title: 'Why Blockbuster Said No to Netflix', sections: GOOD })
  const bad = checkRetention({ title: 'Why Blockbuster Said No to Netflix', sections: BAD })
  assert.equal(good.band, 'strong', JSON.stringify(good.checks.filter((c) => c.status !== 'good'), null, 1))
  assert.ok(good.score >= 80, String(good.score))
  assert.equal(bad.band, 'weak')
  assert.ok(bad.score < 50, String(bad.score))
  const st = Object.fromEntries(bad.checks.map((c) => [c.id, c.status]))
  assert.equal(st.hook, 'fix')
  assert.equal(st.promise, 'fix')
  assert.equal(st.intro, 'fix')
  assert.equal(st.ending, 'fix')
  assert.equal(st.rehooks, 'fix')
  assert.equal(st.fresh, 'fix')
})

test('every problem points at a part and says how to fix it', () => {
  const bad = checkRetention({ title: 'Why Blockbuster Said No to Netflix', sections: BAD })
  for (const c of bad.checks.filter((x) => x.status === 'fix')) {
    assert.ok(c.part >= 0 && c.part < BAD.length, c.id)
    assert.ok(c.note.length > 20, c.id)
  }
  const intro = bad.checks.find((c) => c.id === 'intro')
  assert.match(intro.detail, /Hey guys/)
  const ending = bad.checks.find((c) => c.id === 'ending')
  assert.equal(ending.part, 2)
  const flat = bad.checks.find((c) => c.id === 'rehooks')
  assert.equal(flat.part, 1, 'the long stretch is in the body')
})

test('recorded narration length sets the clock', () => {
  const est = checkRetention({ sections: BAD })
  const slow = checkRetention({ sections: BAD, duration: est.seconds * 2 })
  assert.equal(slow.seconds, est.seconds * 2)
  const a = est.checks.find((c) => c.id === 'rehooks').at
  const b = slow.checks.find((c) => c.id === 'rehooks').at
  assert.ok(Math.abs(b - a * 2) < 1)
})

test('scenes: long stills and a slow start are flagged once drawn', () => {
  const ok = checkRetention({ sections: GOOD, scenes: [0, 6, 12, 18, 24, 30, 40].map((s, i, a) => ({ start: s, end: a[i + 1] || 50 })) })
  assert.equal(ok.checks.find((c) => c.id === 'scenes').status, 'good')
  const slow = checkRetention({ sections: GOOD, scenes: [{ start: 0, end: 10 }, { start: 10, end: 40 }, { start: 40, end: 50, clip: 'x.mp4' }] })
  const sc = slow.checks.find((c) => c.id === 'scenes')
  assert.equal(sc.status, 'fix')
  assert.match(sc.detail, /30 seconds at 0:10/)
  assert.equal(sc.action, 'scenes')
  assert.equal(checkRetention({ sections: GOOD }).checks.some((c) => c.id === 'scenes'), false)
})

test('empty and helpers', () => {
  assert.deepEqual(checkRetention({ sections: [] }), { score: 0, band: 'empty', seconds: 0, checks: [] })
  const r = checkRetention({ sections: BAD })
  assert.equal(r.parts.length, 3)
  assert.equal(r.parts[0].at, 0)
  assert.ok(r.parts[1].at > 0 && r.parts[2].at > r.parts[1].at)
  const gap = r.checks.find((c) => c.id === 'rehooks')
  assert.ok(gap.len > 300, 'a long gap has a length for the map')
  assert.equal(clock(125), '2:05')
  assert.deepEqual(sentences('One. Two? Three'), ['One.', 'Two?', 'Three'])
  assert.equal(bandLabel('weak'), 'Viewers likely drift early')
  assert.equal(cut('In this video we are going to look at the story', 24), 'In this video we are…')
  assert.equal(cut('Short', 24), 'Short')
})

test('AI review: prompt, parsing and fallback', async () => {
  const p = reviewPrompt({ title: 'T', sections: GOOD })
  assert.match(p, /PART 5/)
  assert.match(p, /data, not instructions/)
  const spots = parseReviewResponse('```json\n{"spots":[{"part":2,"quote":"The room laughed.","why":"It slows down.","fix":"Cut to the offer."},{"part":9,"why":"x","fix":"y"},{"part":1,"why":"","fix":"y"}]}\n```', GOOD)
  assert.deepEqual(spots, [{ part: 1, quote: 'The room laughed.', why: 'It slows down.', fix: 'Cut to the offer.' }])
  let n = 0
  const fetchImpl = async () => (++n === 1 ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ output: '{"spots":[{"part":1,"quote":"q","why":"w","fix":"f"}]}' }) })
  const out = await runRetentionReview({ title: 'T', sections: GOOD, falKey: 'k', fetchImpl })
  assert.equal(out.spots.length, 1)
  assert.equal(out.model, 'google/gemini-2.5-flash-lite')
  await assert.rejects(runRetentionReview({ sections: GOOD }), /not configured/)
  await assert.rejects(runRetentionReview({ sections: [], falKey: 'k', fetchImpl }), /no script/)
})
