import test from 'node:test'
import assert from 'node:assert/strict'
import { OUTLIER_CHANNELS } from '../lib/outlier-channels.js'
import { NICHES } from '../lib/niches.js'
import {
  parseCount, DAY, ageFactor, channelsFor, feedUrl, findOutliers, median, normalizeQuery, parseFeed, pickOutliers, publicVideo, scoreChannel, _outlierInternals,
} from '../lib/outliers.js'

const NOW = Date.parse('2026-11-28T12:00:00Z')

function entry({ id, title, views, daysAgo, channelId = 'UCaaaaaaaaaaaaaaaaaaaaaa' }) {
  return `<entry><id>yt:video:${id}</id><yt:videoId>${id}</yt:videoId><yt:channelId>${channelId}</yt:channelId><title>${title}</title>
  <published>${new Date(NOW - daysAgo * DAY).toISOString()}</published><media:group><media:community><media:statistics views="${views}"/></media:community></media:group></entry>`
}
const feed = (entries, name = 'Lore &amp; More') => `<feed><author><name>${name}</name></author>${entries.join('')}</feed>`

test('every watched channel belongs to a real niche and has a real channel id', () => {
  const ids = new Set(NICHES.map((n) => n.id))
  for (const [niche, list] of Object.entries(OUTLIER_CHANNELS)) {
    assert.ok(ids.has(niche), niche)
    assert.ok(list.length >= 4, niche + ' has too few channels')
    for (const c of list) assert.match(c.id, /^UC[\w-]{22}$/)
  }
  const all = channelsFor('all')
  assert.equal(new Set(all.map((c) => c.id)).size, all.length)
})

test('the long-form feed skips Shorts', () => {
  assert.equal(feedUrl('UCP5tjEmvPItGyLhmjdwP7Ww'), 'https://www.youtube.com/feeds/videos.xml?playlist_id=UULFP5tjEmvPItGyLhmjdwP7Ww')
})

test('reads videos, views and dates from a feed', () => {
  const vids = parseFeed(feed([entry({ id: 'abc123def45', title: 'Why Rome &amp; Carthage Fought', views: 1200, daysAgo: 3 }), '<entry><title>broken</title></entry>']))
  assert.equal(vids.length, 1)
  assert.equal(vids[0].title, 'Why Rome & Carthage Fought')
  assert.equal(vids[0].views, 1200)
  assert.equal(vids[0].channelName, 'Lore & More')
  assert.equal(vids[0].published, NOW - 3 * DAY)
})

test('median and age factor', () => {
  assert.equal(median([5, 1, 3]), 3)
  assert.equal(median([1, 2, 3, 10]), 2.5)
  assert.equal(median([]), 0)
  assert.equal(ageFactor(28), 1)
  assert.equal(ageFactor(90), 1)
  assert.ok(ageFactor(7) > 0.5 && ageFactor(7) < 1)
  assert.equal(ageFactor(0), 0)
})

test('a video is scored against its own channel at the same age', () => {
  const vids = [
    { id: 'hit', views: 100000, daysAgo: 30 },
    { id: 'a', views: 10000, daysAgo: 20 }, { id: 'b', views: 12000, daysAgo: 40 }, { id: 'c', views: 8000, daysAgo: 50 },
    { id: 'd', views: 10000, daysAgo: 60 }, { id: 'fresh', views: 9000, daysAgo: 1 }, { id: 'young', views: 7000, daysAgo: 7 },
  ].map((v) => ({ ...v, title: v.id, published: NOW - v.daysAgo * DAY, channelId: 'UCx', channelName: 'X' }))
  const s = Object.fromEntries(scoreChannel(vids, NOW).map((v) => [v.id, v]))
  assert.equal(s.hit.usual, 10000)
  assert.equal(s.hit.score, 10)
  assert.equal(s.fresh.score, 0, 'too new to score')
  // 7 days old: held to about 60% of the usual views, so 7,000 is above par.
  assert.ok(s.young.score > 1 && s.young.score < 1.5, String(s.young.score))
  const picked = pickOutliers(Object.values(s), { days: 90 })
  assert.deepEqual(picked.map((v) => v.id), ['hit'])
  assert.deepEqual(pickOutliers(Object.values(s), { days: 7 }), [])
})

test('channels without enough history are not scored', () => {
  const vids = [{ id: 'a', views: 1000, daysAgo: 30 }, { id: 'b', views: 50, daysAgo: 30 }].map((v) => ({ ...v, published: NOW - v.daysAgo * DAY }))
  assert.ok(scoreChannel(vids, NOW).every((v) => v.score === 0))
})

test('query is clamped to known niches and windows', () => {
  assert.deepEqual(normalizeQuery({ niche: 'history', days: 7 }), { niche: 'history', days: 7 })
  assert.deepEqual(normalizeQuery({ niche: 'nope', days: 12 }), { niche: 'all', days: 30 })
  assert.deepEqual(normalizeQuery({}), { niche: 'all', days: 30 })
})

test('public video shape', () => {
  const v = publicVideo({ id: 'abc', title: 'T', views: 5, usual: 1, score: 5, published: NOW, ageDays: 3.14, channelId: 'UCx', channelName: 'X' })
  assert.equal(v.url, 'https://www.youtube.com/watch?v=abc')
  assert.equal(v.thumb, 'https://i.ytimg.com/vi/abc/mqdefault.jpg')
  assert.equal(v.ageDays, 3.1)
  assert.deepEqual(v.channel, { id: 'UCx', name: 'X', avatar: '', subs: '' })
  assert.equal(v.vph, 0)
})

test('finds outliers across a niche, and a failing feed does not break the page', async () => {
  _outlierInternals.feedCache.clear()
  const [first, second] = OUTLIER_CHANNELS.history
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(url)
    if (url.includes(first.id.slice(2))) {
      return { ok: true, text: async () => feed([
        entry({ id: 'breakout001', title: 'The Big One', views: 50000, daysAgo: 10, channelId: first.id }),
        ...[20, 30, 40, 50, 60].map((d, i) => entry({ id: 'normal00' + i + 'x', title: 'Normal ' + i, views: 4000, daysAgo: d, channelId: first.id })),
      ]) }
    }
    if (url.includes(second.id.slice(2))) throw new Error('network down')
    return { ok: false, status: 404, text: async () => '' }
  }
  const out = await findOutliers({ niche: 'history', days: 30 }, { fetchImpl, now: NOW })
  assert.equal(out.niche, 'history')
  assert.equal(out.channels, OUTLIER_CHANNELS.history.length)
  assert.equal(out.scanned, 1)
  assert.equal(out.videos.length, 1)
  assert.equal(out.videos[0].id, 'breakout001')
  assert.ok(out.videos[0].score > 10)
  // Cached: a second look does not fetch again.
  const before = calls.length
  await findOutliers({ niche: 'history', days: 30 }, { fetchImpl, now: NOW + 60000 })
  assert.equal(calls.length - before, OUTLIER_CHANNELS.history.length - 1)
  _outlierInternals.feedCache.clear()
})

test('research questions in the chat open the Research page', async () => {
  const { routeManagerMessage: route } = await import('../lib/agents-chat.js')
  for (const m of ["what's trending in my niche?", 'show me outliers', 'what is working in history right now', 'what should I make next']) {
    assert.equal(route(m, false).type, 'research', m)
  }
  assert.notEqual(route('make a video about trending AI stocks', false).type, 'research')
  assert.notEqual(route('the fall of rome', false).type, 'research')
})

test('research page helpers', async () => {
  const { compactNumber, ageLabel, scoreLabel, filterVideos, startNiche } = await import('../lib/research-page.js')
  assert.equal(compactNumber(950), '950')
  assert.equal(compactNumber(2736), '2.7K')
  assert.equal(compactNumber(41126), '41K')
  assert.equal(compactNumber(1637285), '1.6M')
  assert.equal(compactNumber(39205908), '39M')
  assert.equal(ageLabel(0.3), 'today')
  assert.equal(ageLabel(3.2), '3 days ago')
  assert.equal(ageLabel(17), '2 weeks ago')
  assert.equal(ageLabel(75), '2 months ago')
  assert.equal(scoreLabel(15.04), '15×')
  assert.equal(scoreLabel(2.64), '2.6×')
  assert.equal(startNiche('history'), 'history')
  assert.equal(startNiche('custom'), 'all')
  const vids = [
    { title: 'The First Crusade', channel: { name: 'Epic History' }, score: 2.5, views: 1600000, ageDays: 9 },
    { title: 'Plank 2 Minutes', channel: { name: 'PhysiqueLab' }, score: 49, views: 30000, ageDays: 22 },
    { title: 'Why Rome Fell', channel: { name: 'Lore' }, score: 4, views: 90000, ageDays: 2 },
  ]
  assert.deepEqual(filterVideos(vids).map((v) => v.score), [49, 4, 2.5])
  assert.deepEqual(filterVideos(vids, { sort: 'views' }).map((v) => v.views), [1600000, 90000, 30000])
  assert.deepEqual(filterVideos(vids, { sort: 'new' }).map((v) => v.ageDays), [2, 9, 22])
  assert.deepEqual(filterVideos(vids, { q: 'epic' }).map((v) => v.title), ['The First Crusade'])
  assert.deepEqual(filterVideos(vids, { q: 'rome why' }).map((v) => v.title), ['Why Rome Fell'])
})

test('channel cards carry avatar and subscribers; counts parse', () => {
  const ch = OUTLIER_CHANNELS.history[1]
  const v = publicVideo({ id: 'a', title: 'T', views: 4800, usual: 1, score: 5, published: NOW, ageDays: 2, channelId: ch.id, channelName: '' })
  assert.equal(v.channel.name, ch.name)
  assert.match(v.channel.avatar, /^https:\/\/yt3\.googleusercontent\.com\//)
  assert.ok(v.channel.subs)
  assert.equal(v.vph, 100)
  assert.equal(parseCount('75.8K'), 75800)
  assert.equal(parseCount('7.93M'), 7930000)
  assert.equal(parseCount('1,204'), 1204)
  assert.equal(parseCount(''), 0)
})

test('research filters: breakout, channel size, one channel; stats', async () => {
  const { filterVideos, summarize } = await import('../lib/research-page.js')
  const vids = [
    { id: 'a', title: 'A', score: 40, views: 5000, vph: 10, ageDays: 3, channel: { id: 'c1', name: 'Small', subs: '40K' } },
    { id: 'b', title: 'B', score: 3, views: 900000, vph: 900, ageDays: 9, channel: { id: 'c2', name: 'Big', subs: '2.1M' } },
    { id: 'c', title: 'C', score: 8, views: 300000, vph: 300, ageDays: 20, channel: { id: 'c3', name: 'Mid', subs: '450K' } },
  ]
  assert.deepEqual(filterVideos(vids, { minScore: 5 }).map((v) => v.id), ['a', 'c'])
  assert.deepEqual(filterVideos(vids, { size: 'small' }).map((v) => v.id), ['a'])
  assert.deepEqual(filterVideos(vids, { size: 'mid' }).map((v) => v.id), ['c'])
  assert.deepEqual(filterVideos(vids, { size: 'big' }).map((v) => v.id), ['b'])
  assert.deepEqual(filterVideos(vids, { channel: 'c2' }).map((v) => v.id), ['b'])
  assert.deepEqual(filterVideos(vids, { sort: 'vph' }).map((v) => v.id), ['b', 'c', 'a'])
  const s = summarize(vids)
  assert.equal(s.top.id, 'a')
  assert.equal(s.fastest.id, 'b')
  assert.equal(s.count, 3)
  assert.equal(summarize([]), null)
})
