import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

// A pretend shared store (the Upstash form of lib/kv.js), so series, runs and their due times really save and load.
process.env.UPSTASH_REDIS_REST_URL = 'https://kv.test'
process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'
process.env.TUBEOPS_SERVICE_SECRET = 'k'.repeat(40)
const store = new Map()
const realFetch = globalThis.fetch
globalThis.fetch = async (url, opts = {}) => {
  if (String(url) !== 'https://kv.test') throw new Error('unexpected request: ' + url) // kick() expects and ignores this
  const [cmd, key, ...rest] = JSON.parse(opts.body)
  const ok = (result) => new Response(JSON.stringify({ result }), { status: 200 })
  if (cmd === 'GET') return ok(store.has(key) ? store.get(key) : null)
  if (cmd === 'DEL') { store.delete(key); return ok(1) }
  if (cmd === 'SET') {
    if (rest.includes('NX') && store.has(key)) return ok(null)
    store.set(key, rest[0])
    return ok('OK')
  }
  return ok(null)
}
test.after(() => { globalThis.fetch = realFetch })

const { mintSeriesPass, seriesPassConfigured, MAX_LIFETIME_S } = await import('../lib/series-pass.js')
const series = await import('../lib/series.js')
const { jwtExpMs } = await import('../lib/session-store.js')
const runsApi = await import('../lib/runs-api.js')
const { decryptRecord, encryptRecord } = await import('../lib/youtube.js')

const get = (key) => (store.has(key) ? JSON.parse(store.get(key)) : null)
const OWNER = 'user-1'
const WHO = { owner: OWNER, uid: 'user-1', email: 'a@b.co' }
// 2026-12-09 is a Wednesday. 15:00 in New York is 20:00 UTC (EST).
const at = (hhmm, day = 9) => { const [h, m] = hhmm.split(':').map(Number); return Date.UTC(2026, 11, day, h, m) }

test('the pass the site makes is exactly the one the backend\'s tests check, and reads like a sign-in', () => {
  // The same string is in the backend repo's test/seriesPass.test.js: the two copies of the format can't drift apart.
  const pass = mintSeriesPass({ sub: 'user-1', email: 'a@b.co' }, { env: { TUBEOPS_SERVICE_SECRET: 'k'.repeat(40) }, now: Date.UTC(2026, 11, 9, 12, 0, 0) })
  assert.equal(pass, 'eyJhbGciOiJIUzI1NiIsInR5cCI6IlRPUyJ9.eyJzdWIiOiJ1c2VyLTEiLCJlbWFpbCI6ImFAYi5jbyIsImF1ZCI6InR1YmVvcHMtc2VyaWVzIiwiaWF0IjoxNzk2ODE3NjAwLCJleHAiOjE3OTY4MTk0MDB9.vL4yUhMmEPbEuQFi1sEoF7NKxoYzG5e5fQzF8oLHWXM')
  assert.equal(jwtExpMs(pass), Date.UTC(2026, 11, 9, 12, 30, 0), 'runs see when it ends, as with a sign-in')
  const long = mintSeriesPass({ sub: 'u' }, { env: { TUBEOPS_SERVICE_SECRET: 'k'.repeat(40) }, now: 0, ttlS: 99999 })
  assert.equal(jwtExpMs(long), MAX_LIFETIME_S * 1000)
})

test('no pass and no series without a long enough secret', () => {
  assert.equal(seriesPassConfigured({}), false)
  assert.equal(seriesPassConfigured({ TUBEOPS_SERVICE_SECRET: 'short' }), false)
  assert.equal(seriesPassConfigured({ TUBEOPS_SERVICE_SECRET: 'x'.repeat(32) }), true)
  assert.throws(() => mintSeriesPass({ sub: 'u' }, { env: {} }), (e) => e.code === 'series_off')
})

test('settings are off until turned on, cleaned, and default to 3 PM Eastern', () => {
  const s = series.normalizeSeries({ topics: 'Rome\n  \nab\n  The fall of Troy  ', stopAfter: 9, time: '25:00', tz: 'Mars/Base' })
  assert.equal(s.on, false)
  assert.deepEqual(s.topics, ['Rome', 'The fall of Troy'], 'blank and too-short lines dropped')
  assert.equal(s.stopAfter, 0)
  assert.equal(s.time, '15:00')
  assert.equal(s.tz, 'America/New_York')
  assert.equal(s.autoTopics, true)
})

test('each day\'s episode starts 3 hours before it posts; too close to the time, it moves to the next day', () => {
  const s = { on: true, time: '15:00', tz: 'America/New_York' }
  assert.deepEqual(series.nextEpisode(s, at('14:00')), { day: '2026-12-09', postAt: at('20:00'), makeAt: at('17:00') })
  // 14:20 in New York: 40 minutes isn't enough to make it.
  assert.equal(series.nextEpisode(s, at('19:20')).day, '2026-12-10')
  // Today's was made: tomorrow's is next.
  assert.equal(series.nextEpisode({ ...s, lastDay: '2026-12-09' }, at('14:00')).day, '2026-12-10')
  // Summer time: 15:00 in New York is 19:00 UTC.
  assert.equal(series.nextEpisode(s, Date.UTC(2026, 6, 1, 12)).postAt, Date.UTC(2026, 6, 1, 19))
  // Another zone.
  assert.equal(series.nextEpisode({ ...s, time: '18:30', tz: 'Asia/Kolkata' }, at('06:00')).postAt, at('13:00'))
})

test('the app never sees whose pass it is', () => {
  const view = series.publicSeries({ on: true, uid: 'user-1', email: 'a@b.co', topics: ['Rome'] }, at('14:00'))
  assert.equal(JSON.stringify(view).includes('user-1'), false)
  assert.equal(JSON.stringify(view).includes('a@b.co'), false)
  assert.equal(view.next.topic, 'Rome')
})

const channel = { id: 'ch1', name: 'Old Rome', about: 'Daily life in ancient Rome', niche: 'history', voiceId: 'v1', durationId: 'long_300', videos: [] }

function deps(over = {}) {
  const calls = { started: [], ideas: [] }
  const d = {
    requireUser: async (pass) => { calls.pass = pass; return { user: { id: 'user-1', email: 'a@b.co' }, token: pass } },
    ownerOf: (u) => u.id,
    accountView: async () => ({ plan_active: true, credits_left: 5000 }),
    loadChannels: async () => [channel],
    channelOf: (c) => ({ ...c }),
    estimate: () => ({ credits: 300, tooLong: false }),
    runSettings: (ch, { topic }) => ({ topic, channel: ch.id, durationId: ch.durationId, voiceId: ch.voiceId, review: ['script'] }),
    ideas: async (q) => { calls.ideas.push(q); return { status: 200, body: { ideas: [{ topic: 'What Romans ate' }, { topic: 'Roman toilets' }] } } },
    startRun: async (a) => { calls.started.push(a); return { status: 201, body: { run: { id: 'run' + calls.started.length } } } },
    uploadsReady: async () => 'ok',
    ...over,
  }
  return { d, calls }
}

test('turned on, a series waits for its time, makes that day\'s episode once, then waits for the next day', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true, time: '15:00', tz: 'America/New_York', topics: ['The fall of Rome', 'Gladiators'] }, at('14:00'))
  assert.equal(get(series._test.DUE_KEY)['user-1|ch1'], at('17:00'))
  const { d, calls } = deps()
  // 11:59 in New York: not yet.
  assert.equal((await series.sweepSeries(d, at('16:59'))).seriesLooked, 0)
  const out = await series.sweepSeries(d, at('17:00'))
  assert.equal(out.seriesStarted, 1)
  const run = calls.started[0]
  assert.equal(run.settings.topic, 'The fall of Rome', 'the list comes first, in order')
  assert.deepEqual(run.settings.review, [], 'nobody is there to check a script, so it never waits for one')
  assert.deepEqual(run.series, { channel: 'ch1', day: '2026-12-09', sub: 'user-1', email: 'a@b.co' })
  assert.equal(run.token, calls.pass, 'the run works on the pass the account was looked up with')
  const s = (await series.loadAllSeries(OWNER)).ch1
  assert.deepEqual(s.topics, ['Gladiators'])
  assert.equal(s.lastDay, '2026-12-09')
  assert.equal(s.made, 1)
  assert.equal(s.history[0].runId, 'run1')
  // The next look is tomorrow at noon New York time; a look before then starts nothing.
  assert.equal(get(series._test.DUE_KEY)['user-1|ch1'], at('17:00', 10))
  await series.sweepSeries(d, at('19:00'))
  assert.equal(calls.started.length, 1, 'never twice in one day')
  await series.makeEpisode(OWNER, 'ch1', at('19:00'), d)
  assert.equal(calls.started.length, 1, 'not even when looked at directly')
})

test('with the list used up, it takes the first of today\'s ideas it hasn\'t made yet', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true, topics: [] }, at('14:00'))
  const all = await series.loadAllSeries(OWNER)
  all.ch1.history = [{ day: '2026-12-08', topic: 'What Romans ate', runId: 'old', status: 'started' }]
  store.set(series._test.seriesKey(OWNER), JSON.stringify(all))
  const { d, calls } = deps()
  await series.makeEpisode(OWNER, 'ch1', at('17:00'), d)
  assert.equal(calls.started[0].settings.topic, 'Roman toilets')
  assert.equal(calls.ideas[0].niche, 'history')
  assert.ok(calls.ideas[0].avoid.includes('What Romans ate'))
})

test('a day that can\'t be made is skipped and said so; three in a row pause the series', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true, topics: ['A', 'Bbb', 'Ccc', 'Ddd'].map((t) => t + ' topic') }, at('14:00'))
  const { d, calls } = deps({ accountView: async () => ({ plan_active: true, credits_left: 120 }) })
  const one = await series.makeEpisode(OWNER, 'ch1', at('17:00'), d)
  assert.equal(one.skipped, true)
  assert.match(one.note, /Not enough credits.*300.*120/)
  let s = (await series.loadAllSeries(OWNER)).ch1
  assert.equal(s.on, true)
  assert.equal(s.lastDay, '2026-12-09')
  assert.equal(s.topics.length, 4, 'a skipped day keeps its topic for the next one')
  await series.makeEpisode(OWNER, 'ch1', at('17:00', 10), d)
  await series.makeEpisode(OWNER, 'ch1', at('17:00', 11), d)
  s = (await series.loadAllSeries(OWNER)).ch1
  assert.equal(s.on, false)
  assert.match(s.error, /paused after 3 missed days/)
  assert.equal(get(series._test.DUE_KEY)['user-1|ch1'], undefined)
  assert.equal(calls.started.length, 0, 'nothing was paid for')
  // Turned on again, it starts fresh.
  await series.saveSeries(WHO, 'ch1', { on: true }, at('14:00', 12))
  s = (await series.loadAllSeries(OWNER)).ch1
  assert.equal(s.skipped, 0)
  assert.equal(s.error, '')
})

test('no plan, no narrator, too long for the plan, or no topic: skipped, never started', async () => {
  for (const [over, note] of [
    [{ accountView: async () => ({ plan_active: false, credits_left: 9999 }) }, /plan isn’t active/],
    [{ loadChannels: async () => [{ ...channel, voiceId: '' }] }, /narrator/],
    [{ estimate: () => ({ credits: 10, tooLong: true }) }, /longer than your plan/],
    [{ ideas: async () => ({ status: 200, body: { ideas: [] } }) }, /used already|no topic/i],
    [{ uploadsReady: async () => 'off' }, /uploads are off/],
    [{ uploadsReady: async () => 'reconnect' }, /connecting again/],
  ]) {
    store.clear()
    await series.saveSeries(WHO, 'ch1', { on: true }, at('14:00'))
    const { d, calls } = deps(over)
    const out = await series.makeEpisode(OWNER, 'ch1', at('17:00'), d)
    assert.equal(out.skipped, true, String(note))
    assert.match(out.note, note)
    assert.equal(calls.started.length, 0)
  }
})

test('a busy channel or a busy TubeOps is tried again soon without losing the day', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true, topics: ['The fall of Rome'] }, at('14:00'))
  const busy = deps({ startRun: async () => ({ status: 409, body: { error: 'busy' } }) })
  const out = await series.makeEpisode(OWNER, 'ch1', at('17:00'), busy.d)
  assert.equal(out.retry, true)
  assert.equal(get(series._test.DUE_KEY)['user-1|ch1'], at('17:05'))
  const down = deps({ requireUser: async () => { throw Object.assign(new Error('busy'), { status: 503 }) } })
  await series.makeEpisode(OWNER, 'ch1', at('17:05'), down.d)
  assert.equal(get(series._test.DUE_KEY)['user-1|ch1'], at('17:15'))
  const s = (await series.loadAllSeries(OWNER)).ch1
  assert.equal(s.lastDay, '', 'the day is still to be made')
  assert.deepEqual(s.topics, ['The fall of Rome'])
  const fine = deps()
  await series.makeEpisode(OWNER, 'ch1', at('17:15'), fine.d)
  assert.equal(fine.calls.started.length, 1)
})

test('a series stops after its number of episodes, and when its channel is deleted', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true, stopAfter: 7 }, at('14:00'))
  const all = await series.loadAllSeries(OWNER)
  all.ch1.made = 7
  store.set(series._test.seriesKey(OWNER), JSON.stringify(all))
  const { d, calls } = deps()
  assert.equal((await series.makeEpisode(OWNER, 'ch1', at('17:00'), d)).finished, true)
  assert.equal((await series.loadAllSeries(OWNER)).ch1.on, false)
  assert.equal(calls.started.length, 0)

  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true }, at('14:00'))
  const gone = deps({ loadChannels: async () => [] })
  await series.makeEpisode(OWNER, 'ch1', at('17:00'), gone.d)
  const s = (await series.loadAllSeries(OWNER)).ch1
  assert.equal(s.on, false)
  assert.match(s.error, /deleted/)
})

test('a series for another account is never made on this one', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true }, at('14:00'))
  const { d, calls } = deps({ requireUser: async () => ({ user: { id: 'someone-else' } }) })
  const out = await series.makeEpisode(OWNER, 'ch1', at('17:00'), d)
  assert.equal(out.skipped, true)
  assert.equal(calls.started.length, 0)
})

test('a series episode renews its own pass, and other videos never get one', async () => {
  store.clear()
  const { runToken } = runsApi._test
  const now = Date.UTC(2026, 11, 9, 17)
  const old = mintSeriesPass({ sub: 'user-1', email: 'a@b.co' }, { now: now - 29 * 60000 }) // a minute left
  const fresh = await runToken({ id: 'r1', auth: encryptRecord({ access_token: old }), series: { sub: 'user-1', email: 'a@b.co' } }, now)
  assert.notEqual(fresh, old)
  assert.equal(jwtExpMs(fresh), now + 30 * 60000)
  const plain = await runToken({ id: 'r2', auth: encryptRecord({ access_token: old }) }, now)
  assert.equal(plain, old, 'a normal video waits for its owner to come back, as before')
})

test('a series episode is a normal server video, but never becomes the account\'s "latest" one', async () => {
  store.clear()
  process.env.TUBEOPS_SERVER_RUNS = '1'
  const pass = mintSeriesPass({ sub: 'user-1', email: 'a@b.co' })
  const out = await runsApi.startRunFor({ user: { id: 'user-1', email: 'a@b.co' }, token: pass, settings: { topic: 'The fall of Rome', channel: 'ch1' }, origin: 'https://www.tubeops.pro', series: { channel: 'ch1', day: '2026-12-09', sub: 'user-1', email: 'a@b.co' } })
  assert.equal(out.status, 201)
  const run = get(runsApi._test.runKey(out.body.run.id))
  assert.deepEqual(run.series, { channel: 'ch1', day: '2026-12-09', sub: 'user-1', email: 'a@b.co' })
  assert.equal(decryptRecord(run.auth).access_token, pass)
  assert.equal(get(runsApi._test.ownerKey('user-1')), null, 'the app keeps showing what the creator made themselves')
  assert.equal(JSON.stringify(out.body).includes('a@b.co'), false, 'the app never sees whose pass it is')
})

test('the app and the every-minute job are wired up', () => {
  const api = readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  assert.match(api, /if \(sub === 'series' && \(req\.method === 'GET' \|\| req\.method === 'POST'\)\) return handleSeries\(req, res, user, \{ origin: requestOrigin\(req\), ideas: seriesIdeasFor \}\)/)
  assert.match(api, /series = await sweepSeries\(seriesDeps\(\{ origin: requestOrigin\(req\), ideas: seriesIdeasFor \}\)\)/)
  const page = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(page, /\$\{srData\?\.available \|\| srData\?\.loadError \? `<button type="button" class="bs-btn" data-bs-series/, 'the button shows where series can run, and stays when loading them failed')
  assert.doesNotMatch(page.replace(/function chanEps[\s\S]*?\n  \}\n/, ''), /window\.agentsChat\?\.episodes\?\./, 'every episode list includes the series\' own episodes')
  const apiSide = readFileSync(new URL('../lib/series-api.js', import.meta.url), 'utf8')
  assert.match(apiSide, /mode: 'schedule', time: saved\.time, tz: saved\.tz/, 'episodes post at the series\' time')
})

test('changing the daily upload time in the YouTube box moves the series with it', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true, time: '15:00', tz: 'America/New_York' }, at('14:00'))
  assert.equal(await series.followUploadTime(OWNER, 'ch1', { mode: 'now', time: '09:00' }, at('14:00')), null, 'only a daily schedule has a time')
  await series.followUploadTime(OWNER, 'ch1', { mode: 'schedule', time: '09:00', tz: 'Europe/London' }, at('14:00'))
  const s = (await series.loadAllSeries(OWNER)).ch1
  assert.equal(s.time, '09:00')
  assert.equal(s.tz, 'Europe/London')
  // 09:00 in London tomorrow (today's has passed), made from 06:00.
  assert.equal(get(series._test.DUE_KEY)['user-1|ch1'], at('06:00', 10))
})

test('series runs call back to the public site in production', async () => {
  const { seriesOrigin } = await import('../lib/series-api.js')
  assert.equal(seriesOrigin('https://vidso-abc.vercel.app', { VERCEL_ENV: 'production' }), 'https://www.tubeops.pro')
  assert.equal(seriesOrigin('http://127.0.0.1:5173', {}), 'http://127.0.0.1:5173')
  assert.equal(seriesOrigin('x', { SERIES_ORIGIN: 'https://staging.tubeops.pro/' }), 'https://staging.tubeops.pro')
  assert.equal(seriesOrigin('x', { SERIES_ORIGIN: 'http://evil.test', VERCEL_ENV: 'production' }), 'https://www.tubeops.pro', 'never a plain-http address')
})

test('a series picks one of its tracks at random for each episode, never the same twice in a row', async () => {
  store.clear()
  const { musicUrl, trackById } = await import('../lib/music-library.js')
  assert.deepEqual(series.normalizeSeries({ music: ['not-a-track', 'km-crusade', 'km-crusade'] }).music, ['km-crusade'])
  assert.deepEqual(series.normalizeSeries({ music: 'chill' }).music, ['chill'], 'an older single pick still works')
  await series.saveSeries(WHO, 'ch1', { on: true, topics: ['Rome one', 'Rome two', 'Rome three'], music: ['km-crusade', 'km-hero-down'], musicVolume: 0.3 }, at('14:00'))
  const { d, calls } = deps({ random: () => 0 })
  await series.makeEpisode(OWNER, 'ch1', at('17:00'), d)
  await series.makeEpisode(OWNER, 'ch1', at('17:00', 10), d)
  await series.makeEpisode(OWNER, 'ch1', at('17:00', 11), d)
  const urls = calls.started.map((c) => c.settings.music.url)
  assert.deepEqual(urls, [musicUrl(trackById('km-crusade')), musicUrl(trackById('km-hero-down')), musicUrl(trackById('km-crusade'))])
  assert.equal(calls.started[0].settings.music.volume, 0.3)
  assert.deepEqual(series.publicSeries((await series.loadAllSeries(OWNER)).ch1).music, ['km-crusade', 'km-hero-down'])
})

test('every upload that uses library music credits it in the YouTube description, as the licence asks', async () => {
  const { youtubeText } = await import('../lib/youtube-auto.js')
  const { musicUrl, trackById } = await import('../lib/music-library.js')
  const run = { settings: { aspect: '16:9', music: { url: musicUrl(trackById('km-crusade')), volume: 0.2 } }, script: { title: 'Rome burns' } }
  const long = 'x'.repeat(4900)
  const { description } = youtubeText(run, { description: long })
  assert.ok(description.endsWith('Music: "Crusade" Kevin MacLeod (incompetech.com)\nLicensed under Creative Commons: By Attribution 4.0\nhttps://creativecommons.org/licenses/by/4.0/'), 'the credit is never cut off')
  assert.doesNotMatch(youtubeText({ ...run, settings: { aspect: '16:9', music: { url: 'https://example.com/other.mp3' } } }, { description: 'Hi' }).description, /Kevin MacLeod/)
})

test('the music library: 42 credited tracks across the five channel types and two moods', async () => {
  const { MUSIC_LIBRARY, MUSIC_NICHES, tracksFor, defaultMusicFor } = await import('../lib/music-library.js')
  assert.equal(MUSIC_LIBRARY.length, 42)
  assert.deepEqual(MUSIC_NICHES.map((n) => n.id), ['history', 'documentary', 'education', 'kids', 'storytelling', 'mystery', 'calm'])
  for (const n of MUSIC_NICHES) assert.equal(tracksFor(n.id).length, 6, n.id)
  assert.ok(MUSIC_LIBRARY.every((t) => /^[a-z]+\/[a-z0-9-]+\.mp3$/.test(t.file)))
  assert.deepEqual(defaultMusicFor('kids'), tracksFor('kids').map((t) => t.id))
})

test('caption looks and music are one list, shared by the server and the browser', async () => {
  const shared = await import('../lib/video-options.js')
  const mcp = await import('../lib/tubeops-mcp.js')
  assert.equal(mcp.CAPTION_LOOKS, shared.CAPTION_LOOKS)
  assert.equal(mcp.MUSIC, shared.MUSIC)
  const src = readFileSync(new URL('../lib/video-options.js', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /^import /m, 'nothing the browser can\'t load')
})

test('Series is in the top bar and the phone menu, at /series, with its own page', () => {
  const page = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(page, /<button type="button" class="topnav-item nav-pill" id="nav-series" data-panel="series" onclick="switchPanel\('series',this\)">Series<\/button>/)
  assert.ok(page.indexOf('id="nav-agent"') < page.indexOf('id="nav-series"') && page.indexOf('id="nav-series"') < page.indexOf('id="nav-mcp"'), 'between Home and MCP')
  assert.match(page, /data-panel="series" onclick="closeMobileNav\(\);switchPanel\('series',this\)">Series</)
  assert.match(page, /<div class="panel content-glow" id="panel-series"><div id="series-root"><\/div><\/div>/)
  assert.match(page, /series:'\/series'/)
  assert.match(page, /window\.seriesStudio = initBrandStudio\(\{ root: document\.getElementById\('series-root'\), mode: 'series', getUser: \(\) => currentUser \}\)/)
  assert.match(page, /if \(id === 'series'\) \{ try \{ window\.seriesStudio\?\.show\(\) \} catch \(_\) \{\} \}/)
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.ok(vercel.rewrites.some((r) => r.source === '/series' && r.destination === '/dashboard/index.html'))
  assert.match(readFileSync(new URL('../scripts/local-preview.mjs', import.meta.url), 'utf8'), /\['\/series', '\/dashboard\/index\.html'\]/)
})

test('Create series is the channel steps, then music, YouTube and schedule', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /const STEPS = SERIES \? \[\.\.\.BRAND_STEPS, \.\.\.SERIES_STEPS\] : BRAND_STEPS/)
  assert.match(src, /export const SERIES_STEPS = \[\n  \{ id: 'music'[^\n]*\n  \{ id: 'youtube'[^\n]*\n  \{ id: 'schedule'/)
  // Inside the page module every step list is STEPS, so the Channels page keeps its five and Series gets eight.
  const body = src.slice(src.indexOf('export function initBrandStudio'))
  assert.equal((body.match(/BRAND_STEPS/g) || []).length, 2, 'only in the line that makes STEPS')
  // A new channel reaches the server with its series, and the series posts to the YouTube channel picked.
  assert.match(src, /await seriesSave\(p\.id, \{ on: !!account, account,/)
  const api = readFileSync(new URL('../lib/series-api.js', import.meta.url), 'utf8')
  assert.match(api, /if \(body\?\.profile && String\(body\.profile\.id \|\| ''\) === channel/)
  assert.match(api, /const account = want\.account && usable\(want\.account\) \? String\(want\.account\)/)
})

test('Create new series always opens the steps; only saving says why it can\'t, before and when Create is pressed', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /<button type="button" class="bs-ep is-new" data-bs-snew><span/, 'never a dead button')
  const start = src.slice(src.indexOf('function newSeries('), src.indexOf('function restoreSeriesDraft()'))
  assert.doesNotMatch(start, /available/, 'starting the steps is never blocked')
  assert.match(src, /if \(!srData\?\.available\) \{ toast\(seriesOffNote\(\)/)
  assert.match(src, /This local copy can’t save series/)
})

test('the Channel step has Reference and Let agent choose, as the home start box does', async () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /data-bs-ref-open aria-expanded="\$\{refOpen\}">\$\{ICO\.link\}Reference<\/button><button type="button" class="bs-chip" data-bs-auto/)
  // The same sources: ideas ranked by how their niche does on YouTube, and the reference reader.
  assert.match(src, /fetch\('\/api\/youtube\/niches\?type=' \+ encodeURIComponent\(genre\)\)/)
  assert.match(src, /const out = await window\.fvReadReference\(url\)/)
  const { GENRES, GENRE_IDEAS } = await import('../lib/onboarding.js')
  for (const g of GENRES) assert.ok(GENRE_IDEAS[g.id]?.length >= 3, `ready-made ideas for ${g.id}`)
  assert.match(readFileSync(new URL('../lib/channel-creator.js', import.meta.url), 'utf8'), /const HERO_IDEAS = GENRE_IDEAS/)
})

test('the Captions step shows the nine word-by-word styles as tiles, first in the shared list', async () => {
  const { CAPTION_LOOKS, CAPTION_STYLES, captionFx } = await import('../lib/video-options.js')
  assert.deepEqual(CAPTION_STYLES.map((id) => CAPTION_LOOKS[id].name), ['Bold Stroke', 'Red Highlight', 'Sleek', 'Karaoke', 'Majestic', 'Beast', 'Elegant', 'Pixel', 'Clarity'])
  assert.deepEqual(Object.keys(CAPTION_LOOKS).slice(0, 9), CAPTION_STYLES, 'shown first wherever looks are listed')
  for (const id of CAPTION_STYLES) assert.ok(['word', 'box'].includes(captionFx(CAPTION_LOOKS[id]).mode), id + ' is drawn word by word')
  assert.equal(captionFx(CAPTION_LOOKS.karaoke_box).box, '#7c3aed')
  assert.equal(captionFx(CAPTION_LOOKS.bold).mode, undefined, 'older looks keep the karaoke fill')
  // Every way a video is made sends the style: the app, Claude/ChatGPT and daily series.
  const page = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(page, /function fvCaptionExtras\(\) \{\n  return captionFx\(FV_CAPTION_LOOKS\[fvState\.captionLook\]\)\n\}/)
  assert.match(readFileSync(new URL('../lib/tubeops-mcp.js', import.meta.url), 'utf8'), /\.\.\.captionFx\(L\),/)
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /<div class="bs-ctiles" role="radiogroup" aria-label="Caption style">\$\{CAPTION_STYLES\.map/)
  assert.match(src, /<details class="bs-cap-more"\$\{custom \? ' open' : ''\}><summary>More options<\/summary>/)
  const { GENRES } = await import('../lib/onboarding.js')
  for (const g of GENRES) assert.ok(CAPTION_STYLES.includes(g.captions), g.id + ' starts on a Captions step style')
})

test('signed out, narrator pickers show the narrators TubeOps adds itself, each with a sample', async () => {
  const { withNewVoices, VOICE_SWITCH } = await import('../lib/voice-switch.js')
  const list = withNewVoices([])
  assert.equal(list.length, VOICE_SWITCH.length)
  assert.ok(list.every((v) => v.id && v.name && /^https:\/\/.+\.mp3$/.test(v.preview_url)))
  const page = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(page, /voices = withNewVoices\(\[\]\)\n/, 'and when the full list fails to load for any reason')
})

test('the Voice step uses Create channel\'s narrator cards: best fits first, play with a filling wave', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  const step = src.slice(src.indexOf("    if (tab === 'voice') {"), src.indexOf("    if (tab === 'captions') {"))
  assert.match(step, /const list = rankVoices\(raw, key\)/)
  assert.match(step, /'Best for ' \+ voiceGroup\(key\)\.label/)
  assert.match(step, /class="bs-vcard\$\{on \? ' is-on' : ''\}" role="radio"/)
  assert.match(step, /data-bs-vwave=/)
  assert.doesNotMatch(step, /bs-voice-txt/, 'not the old plain list')
  assert.match(src, /audio\.ontimeupdate = \(\) => \{\n      const bars = root\.querySelectorAll\(`\[data-bs-vwave=/)
})

test('a Documentary is real footage: no image style step, no still or animated choice, documentary lengths', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /const steps = \(\) => \(draft && usesFootage\(draft\.visualStyle\) \? STEPS\.filter\(\(x\) => x\.id !== 'style'\) : STEPS\)/)
  assert.match(src, /if \(g\.id === 'documentary'\) makeDocumentary\(\)/)
  assert.match(src, /function makeDocumentary\(\) \{\n    draft\.visualStyle = 'doc_footage'\n    draft\.visualMode = 'cheapest'/)
  assert.match(src, /\$\{usesFootage\(d\.visualStyle\) \? '<div class="bs-note">Real archive film and photos/)
  assert.match(src, /if \(usesFootage\(draft\.visualStyle\)\) Object\.assign\(draft, documentaryFormat\(/)
  assert.match(src, /VISUAL_STYLES\.filter\(\(x\) => !sug\.includes\(x\.id\)\)\]\.filter\(\(x\) => !usesFootage\(x\.id\)\)/, 'never offered as a drawn style')
})

test('a new channel or series shows no look until a genre or style is picked, and can\'t be created without one', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /lookPicked = !!existing\n    if \(!existing\) draft\.genre = ''/)
  assert.match(src, /\$\{tab === 'genre' && lookPicked \? heroFrameHtml\(d\) : lookPicked \? frameHtml\(d, d\.aspect === '9:16'\) : `<div class="bs-frame bs-frame-empty/)
  assert.match(src, /function applyGenre\(id\) \{\n    const g = genreById\(id\)\n    if \(!g \|\| !draft\) return\n    lookPicked = true/)
  assert.equal((src.match(/if \(!lookPicked\) \{ toast\('Pick what kind of channel it is first\.'\)/g) || []).length, 2, 'Create channel and Create series')
})

test('on a desktop window each step fits on one screen: buttons always shown, only long lists scroll', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /function fitEditor\(\) \{/)
  assert.match(src, /    bind\(\)\n    fitEditor\(\)/, 'measured after every draw')
  assert.match(src, /const on = window\.innerWidth > 900 && avail >= 420/, 'phones and tiny windows keep a normal scrolling page')
  assert.match(src, /\.bs-edit\.is-fit\{height:var\(--bs-fit-h\);align-items:stretch;/)
  assert.match(src, /html:has\(\.bs-edit\.is-fit\) \.content::before\{bottom:0\}/)
  assert.match(src, /\.bs-edit\.is-fit \.bs-styles,\.bs-edit\.is-fit \.bs-vcards,\.bs-edit\.is-fit \.bs-mlist\{flex:1;min-height:0;max-height:none;overflow-y:auto\}/)
})

test('the preview draws a Captions-step style as its tile does, at the size Railway renders it', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /const styledLook = \(p\) => \(!p\?\.captionStyle && CAPTION_STYLES\.includes\(p\?\.captions\) \? CAPTION_LOOKS\[p\.captions\] : null\)/)
  assert.match(src, /data-bs-cstyle="\$\{esc\(p\.captions\)\}" style="\$\{tileCss\(L\)\}">\$\{tileCapHtml\(L\)\}/)
  // karaokeAss: size × short side / 720, i.e. 1.5× the app's 1080p numbers; cqmin is the frame's short side.
  assert.match(src, /capCss\(\{ \.\.\.s, size: s\.size \* 1\.5, strokeWidth: \(Number\(s\.strokeWidth\) \|\| 0\) \* 1\.5 \}\)\.replace\(\/cqh\/g, 'cqmin'\)/)
  assert.match(src, /const L = c\.dataset\.bsCstyle && CAPTION_LOOKS\[c\.dataset\.bsCstyle\]; c\.innerHTML = L \? tileCapHtml\(L\) : capLine\(\)/)
})

test('no browser dropdowns in the pages people use: one TubeOps dropdown that stands in for them', async () => {
  for (const f of ['../lib/brand-studio.js', '../lib/agents-chat.js', '../lib/channel-creator.js']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /<select/, f)
  }
  const { ddHtml } = await import('../lib/dropdown.js')
  const html = ddHtml({ label: 'Niche', attrs: 'id="bs-niche" data-bs-niche', value: 'space', options: [{ v: '', l: 'Not set' }, { v: 'space', l: 'Space & science' }] })
  // The <select>'s own name and value live on a hidden input, so code reading .value or listening for change still works.
  assert.match(html, /<input type="hidden" id="bs-niche" data-bs-niche value="space">/)
  assert.match(html, /<span class="tdd-val">Space &amp; science<\/span>/)
  assert.match(html, /class="tdd-opt is-on" role="option" aria-selected="true" data-v="space"/)
  const src = readFileSync(new URL('../lib/dropdown.js', import.meta.url), 'utf8')
  assert.match(src, /input\.dispatchEvent\(new Event\('change', \{ bubbles: true \}\)\)/)
  assert.match(src, /document\.body\.appendChild\(pop\)/, 'the menu opens above the page, so a scrolling step cannot cut it off')
})

test('the Channel step offers the landing\'s five types with their hero videos, and its preview plays the hero scene without captions', async () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /export const HERO_TYPES = \['history', 'education', 'kids', 'storytelling', 'documentary'\]/)
  assert.match(src, /\$\{HERO_TYPES\.map\(\(id\) => genreById\(id\)\)/)
  assert.match(src, /\$\{tab === 'genre' && lookPicked \? heroFrameHtml\(d\)/)
  const hero = src.slice(src.indexOf('function heroFrameHtml'), src.indexOf('const styledLook'))
  assert.match(hero, /class="bs-frame-vid"/)
  assert.doesNotMatch(hero, /data-bs-cap/, 'no captions over the scene')
  // The same files the landing hero plays (lib/channel-creator.js).
  const creator = readFileSync(new URL('../lib/channel-creator.js', import.meta.url), 'utf8')
  assert.match(creator, /site\/vid\/bg-\$\{id\}/)
  assert.match(src, /bgVid: `\$\{R2\}\/site\/vid\/bg-\$\{id\}\.mp4`/)
  assert.match(creator, /site\/vid\/bg-documentary\.mp4/)
  assert.match(src, /bgVid: `\$\{DOC_R2\}\/vid\/bg-documentary\.mp4`/)
})

test('the Captions-step styles render at a usual YouTube caption size: 60–80px on 1080p, wide or Short', async () => {
  const { CAPTION_LOOKS, CAPTION_STYLES } = await import('../lib/video-options.js')
  for (const id of CAPTION_STYLES) {
    const px = CAPTION_LOOKS[id].size * 1080 / 720 // karaokeAss: size × short side / 720
    assert.ok(px >= 60 && px <= 80, `${id} renders at ${px}px`)
  }
})

test('the Video step has no script angle choice: the genre sets it', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /Script angle<\/span>/)
  assert.match(src, /draft\.angle = g\.angle/)
})

test('the Music step: music by niche, pick several, nothing picked to start with, and a volume choice', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  const step = src.slice(src.indexOf("    if (tab === 'music') {"), src.indexOf("    if (tab === 'youtube') {"))
  assert.match(step, /if \(!Array\.isArray\(sdraft\.music\)\) sdraft\.music = \[\]/)
  assert.match(step, /srChips\('mvol', MUSIC_VOLUMES/, 'Quiet, Medium or Loud under the narrator')
  assert.match(src, /musicVolume: sdraft\.musicVolume \|\| 0\.2, approve: !!sdraft\.approve, ifLate: sdraft\.ifLate \|\| 'post' \}, p, make\)/)
  assert.match(step, /role="tablist" aria-label="Music by niche">\$\{MUSIC_NICHES\.map/)
  assert.match(step, /role="checkbox" aria-checked="\$\{on\}" data-bs-mpick=/)
  assert.match(step, /data-bs-vplay="\$\{esc\(musicUrl\(t\)\)\}"/)
  assert.match(step, /Each video gets one of them at random/)
})

test('the top bar shows the series or channel name as a title; the name is typed once, on the Channel step', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /data-bs-name/, 'no second name box in the top bar')
  assert.match(src, /<span class="bs-name" data-bs-title title="\$\{esc\(d\.name \|\| ''\)\}">\$\{esc\(d\.name \|\| \(SERIES \? 'New series' : 'New channel'\)\)\}<\/span>/)
  assert.match(src, /if \(draft\) \{ draft\.name = ''; render\(\) \}/, 'a new series starts unnamed')
})

test('Make now starts an episode straight away, outside the schedule, and the daily ones carry on as planned', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true, time: '15:00', tz: 'America/New_York', topics: ['The fall of Rome', 'Gladiators'] }, at('14:00'))
  const due = get(series._test.DUE_KEY)['user-1|ch1']
  const { d, calls } = deps()
  // 9 AM in New York, hours before today's episode is due.
  const out = await series.makeEpisodeNow(OWNER, 'ch1', d, { topic: 'How Romans built roads', post: 'public' }, at('14:00'))
  assert.equal(out.started, 'run1')
  assert.equal(out.topic, 'How Romans built roads', 'its own topic, not the list’s')
  assert.deepEqual(calls.started[0].series, { channel: 'ch1', day: '2026-12-09', sub: 'user-1', email: 'a@b.co', now: true, post: 'public' })
  assert.equal(calls.started[0].token, calls.pass, 'made on the series pass, exactly as the daily job makes them')
  const s = (await series.loadAllSeries(OWNER)).ch1
  assert.deepEqual(s.topics, ['The fall of Rome', 'Gladiators'], 'the list is kept for the daily episodes')
  assert.equal(s.lastDay, '', 'today’s daily episode is still to come')
  assert.equal(s.made, 1)
  assert.equal(s.history[0].now, true)
  assert.equal(get(series._test.DUE_KEY)['user-1|ch1'], due, 'the daily job’s time is unchanged')
  // Without a topic it takes the first on the list, and posts private unless asked otherwise.
  const two = await series.makeEpisodeNow(OWNER, 'ch1', d, {}, at('14:10'))
  assert.equal(two.topic, 'The fall of Rome')
  assert.equal(calls.started[1].series.post, 'private')
  // Today's daily episode is still made at its time.
  await series.sweepSeries(d, at('17:00'))
  assert.equal(calls.started.length, 3)
  assert.equal(calls.started[2].settings.topic, 'Gladiators')
})

test('Make now that can’t start says why, and never counts as a missed day', async () => {
  store.clear()
  await series.saveSeries(WHO, 'ch1', { on: true, topics: ['The fall of Rome'] }, at('14:00'))
  const poor = deps({ accountView: async () => ({ plan_active: true, credits_left: 120 }) })
  const out = await series.makeEpisodeNow(OWNER, 'ch1', poor.d, {}, at('14:00'))
  assert.equal(out.failed, true)
  assert.match(out.note, /Not enough credits for this episode.*300.*120/)
  const noYt = deps({ uploadsReady: async () => 'off' })
  assert.equal((await series.makeEpisodeNow(OWNER, 'ch1', noYt.d, {}, at('14:00'))).note, 'Automatic YouTube uploads are off for this channel.')
  // …unless it isn't going to YouTube at all.
  assert.ok((await series.makeEpisodeNow(OWNER, 'ch1', noYt.d, { post: 'none' }, at('14:00'))).started)
  const busy = deps({ startRun: async () => ({ status: 409, body: {} }) })
  assert.match((await series.makeEpisodeNow(OWNER, 'ch1', busy.d, {}, at('14:00'))).note, /still making another video/)
  const s = (await series.loadAllSeries(OWNER)).ch1
  assert.equal(s.skipped, 0)
  assert.equal(s.error, '')
  assert.equal(s.on, true)
  assert.equal(s.history.filter((h) => h.status === 'skipped').length, 0)
  assert.equal((await series.makeEpisodeNow(OWNER, 'nope', poor.d, {}, at('14:00'))).note, 'This channel has no series yet.')
})

test('a Make now episode goes up as asked, not into the daily schedule’s next slot', async () => {
  store.clear()
  const yt = await import('../lib/youtube-auto.js')
  await yt.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC1', mode: 'schedule', time: '15:00', tz: 'America/New_York' })
  const run = (id, post) => ({ id, owner: OWNER, status: 'done', videoUrl: 'https://x/v.mp4', settings: { channel: 'ch1' }, series: { channel: 'ch1', sub: 'user-1', ...(post ? { now: true, post } : {}) } })
  assert.equal((await yt.enqueueAutoUpload(run('daily'))).mode, 'schedule')
  const priv = await yt.enqueueAutoUpload(run('p1', 'private'))
  assert.equal(priv.mode, 'review')
  assert.equal(priv.reviewPrivacy, 'private')
  assert.equal((await yt.enqueueAutoUpload(run('p2', 'public'))).mode, 'now')
  assert.equal(await yt.enqueueAutoUpload(run('p3', 'none')), null)
})

test('the Series page ends with a Make now step that creates the series and starts episode 1', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /\{ id: 'make', agent: 'manager', name: 'Make now'/)
  assert.match(src, /data-bs-smakenow/)
  assert.match(src, /seriesSave\(p\.id, \{[^\n]*\}, p, make\)/)
  assert.match(src, /data-bs-smake="\$\{esc\(p\.id\)\}"/, 'a running series can make one now from its card')
  const api = readFileSync(new URL('../lib/series-api.js', import.meta.url), 'utf8')
  assert.match(api, /makeEpisodeNow\(owner, channel, seriesDeps\(deps\), opts\)/)
  const route = readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  assert.match(route, /handleSeries\(req, res, user, \{ origin: requestOrigin\(req\), ideas: seriesIdeasFor \}\)/)
})

test('at the plan’s channel limit, Create series explains it on the page instead of popping up the paywall', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  const fn = src.slice(src.indexOf('function newSeries('), src.indexOf('function restoreSeriesDraft()'))
  assert.doesNotMatch(fn, /openPaywall/, 'a paid account out of channel room never gets the paywall by itself')
  assert.match(fn, /srCap = \{ message:/)
  assert.match(src, /<b>All your channels are in use<\/b>/)
  assert.match(src, /data-bs-supgrade/, 'upgrading is a button the creator can choose')
})

test('Make now opens the channel with the episode being made, and the Daily series box can make one now', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /await window\.fvFollowRun\?\.\(runId, id\)/)
  assert.match(src, /window\.brandStudio\?\.openChannel\?\.\(id, \{ live: true \}\)/)
  assert.match(src, /await followEpisode\(p\.id, out\.episode\.runId\)/)
  assert.match(src, /data-bs-snow/)
  assert.match(src, /seriesMakeNow\(id, \{ post: sr\.post \|\| 'private' \}\)/)
  const page = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(page, /window\.fvFollowRun = async \(runId, channel\) => \{/)
  assert.match(page, /if \(!runId \|\| !getToken\(\) \|\| fvServerRunActive\(\) \|\| fvState\.starting\) return false/, 'never takes over a video this tab is making')
})

test('deleting a channel asks in TubeOps’ own pop-up, never the browser’s confirm box; Edit channel’s buttons are real buttons', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /window\.confirm\(/)
  assert.match(src, /await confirmDialog\(\{ title: `Delete \$\{p\.name\}\?`/)
  assert.match(src, /<button type="button" class="bs-btn" data-bs-edit="\$\{esc\(p\.id\)\}">Style, narrator and captions<\/button><button type="button" class="bs-btn is-danger" data-bs-qdel>Delete channel<\/button>/)
  const dlg = readFileSync(new URL('../lib/confirm-dialog.js', import.meta.url), 'utf8')
  assert.match(dlg, /role="alertdialog" aria-modal="true"/)
  assert.match(dlg, /if \(e\.key === 'Escape'\)/)
})

test('nowhere in the app uses the browser’s confirm() or alert() boxes: questions and messages are TubeOps pop-ups', async () => {
  const { readdirSync } = await import('node:fs')
  const files = ['dashboard/index.html', 'api.js', ...readdirSync(new URL('../lib/', import.meta.url)).filter((f) => f.endsWith('.js') && f !== 'confirm-dialog.js').map((f) => 'lib/' + f)]
  for (const f of files) {
    const src = readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\/\/[^\n]*/g, '')
    assert.doesNotMatch(src, /(^|[^a-zA-Z_.$])(window\.)?(confirm|alert)\(/, f)
  }
})

test('a series on a niche TubeOps doesn’t follow still gets topics: the ideas come from its genre and description', async () => {
  store.clear()
  const stored = { ...channel, niche: 'Greek myths', genre: 'storytelling' }
  await series.saveSeries(WHO, 'ch1', { on: true, topics: [] }, at('14:00'))
  const { d, calls } = deps({ loadChannels: async () => [stored] })
  await series.makeEpisodeNow(OWNER, 'ch1', d, {}, at('14:00'))
  assert.equal(calls.ideas[0].niche, 'Greek myths')
  assert.equal(calls.ideas[0].genre, 'storytelling', 'the genre goes along, for ideas without the niche’s videos')
  const route = readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  assert.match(route, /async function seriesIdeasFor\(body\)/)
  assert.match(route, /const known = normalizeQuery\(\{ niche: String\(body\?\.niche \|\| ''\) \}\)\.niche !== 'all'/)
  assert.match(route, /const out = await runChannelAgent\(\{/)
  assert.match(route, /sweepSeries\(seriesDeps\(\{ origin: requestOrigin\(req\), ideas: seriesIdeasFor \}\)\)/)
  assert.match(route, /handleSeries\(req, res, user, \{ origin: requestOrigin\(req\), ideas: seriesIdeasFor \}\)/)
})

test('Approve before posting in the app: the setting in three places, a review pop-up on the episode, a nudge on its series', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /approveHtml\('y', !!s\.approve, s\.ifLate\)/, 'the channel’s YouTube settings')
  assert.match(src, /approveHtml\('sr', !!s\.approve, s\.ifLate, 'episode'\)/, 'the Daily series box')
  assert.match(src, /approveHtml\('wz', !!sdraft\.approve, sdraft\.ifLate, 'episode'\)/, 'Create series')
  assert.match(src, /<div data-bs-review>\$\{reviewHtml\(e\)\}<\/div>/)
  assert.match(src, /youtubeAutoApprove\(id, \{ title:/)
  assert.match(src, /youtubeAutoThumb\(id, r\.note\)/)
  assert.match(src, /window\._api\?\.upload\?\.file\(fd\)/, 'your own thumbnail is kept in TubeOps first')
  assert.match(src, /if \(u\.status === 'awaiting'\) return '<i class="bs-ep-yt is-ask">Needs your OK<\/i>'/)
  assert.match(src, /data-bs-sreview=/)
  const api = readFileSync(new URL('../lib/series-api.js', import.meta.url), 'utf8')
  assert.match(api, /upload: job && job\.owner === owner \? publicJob\(job\) : null/)
  const route = readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  assert.match(route, /if \(\(sub === 'auto-approve' \|\| sub === 'auto-skip' \|\| sub === 'auto-thumb'\) && req\.method === 'POST'\) return handleAutoReview\(req, res, user, token, sub\)/)
  // Behind the plan check, like the other upload actions.
  assert.ok(route.indexOf("sub === 'auto-approve'") > route.indexOf('const plan = evaluatePlan(user)'))
})

test('Edit on a daily series episode opens that episode in the editor, not whichever video the app has loaded', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /const runEdit = one\?\.series && \/\^run-\/\.test\(String\(one\.editId \|\| ''\)\) \? one\.editId : ''/)
  assert.match(src, /window\.agentsChat\?\.openForEdit\?\.\(chan, runEdit \? 'run' : playing, runEdit\)/)
  const chat = readFileSync(new URL('../lib/agents-chat.js', import.meta.url), 'utf8')
  assert.match(chat, /function openForEdit\(chId, id, editId = ''\)/)
  assert.match(chat, /return window\.fvOpenEditProject\?\.\(editId\) \|\| ''/)
})

test('the editor and the other caption pickers offer only the nine caption styles, drawn as rendered', async () => {
  const tiles = await import('../lib/caption-tiles.js')
  const { CAPTION_STYLES } = await import('../lib/video-options.js')
  const html = tiles.captionTilesHtml({ current: 'majestic', attr: 'data-ed-cap' })
  assert.deepEqual([...html.matchAll(/data-ed-cap="([^"]+)"/g)].map((m) => m[1]), CAPTION_STYLES)
  assert.match(html, /class="ctl is-on" role="radio" aria-checked="true" data-ed-cap="majestic"/)
  assert.match(tiles.captionTilesHtml({ current: 'bold' }), /uses .*an older caption style/, 'an older look is named, not silently changed')
  assert.match(tiles.captionTileCss({ font: 'Cinzel', size: 48, color: '#fff' }), /font-weight:400/)
  const chat = readFileSync(new URL('../lib/agents-chat.js', import.meta.url), 'utf8')
  assert.match(chat, /return captionTilesHtml\(\{ current, attr, oldName:/)
  assert.doesNotMatch(chat, /class="ag-capcard/)
})

test('the editor’s Music tab has its own bot, a shape and colour no team member uses', async () => {
  const { AGENTS, HELPERS, agentSvg } = await import('../lib/agents-chat.js')
  const music = HELPERS.find((a) => a.id === 'music')
  assert.ok(music)
  assert.ok(!AGENTS.some((a) => a.c.toLowerCase() === music.c.toLowerCase()), 'its own colour')
  assert.ok(!AGENTS.some((a) => a.body === music.body), 'its own shape')
  assert.ok(!AGENTS.some((a) => a.id === 'music'), 'not on the video team, so never in the crew lists')
  assert.match(agentSvg('music'), new RegExp(`fill="${music.c}"`))
  const src = readFileSync(new URL('../lib/agents-chat.js', import.meta.url), 'utf8')
  assert.match(src, /\['music', 'music', 'Music'\]/)
})

test('My files shows each video in its own shape, and the editor has a Thumbnail tab to change it', () => {
  const page = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(page, /#panel-files \.files-tile-media\{border-radius:10px;aspect-ratio:16\/9\}/)
  assert.match(page, /#panel-files \.files-tile\.is-tall\{grid-row:span 2;display:flex;flex-direction:column\}/)
  assert.match(page, /filesTall\[id\] = h > w \* 1\.05/)
  assert.match(page, /window\.fvUseOwnThumb = \(url\) => \{/)
  const chat = readFileSync(new URL('../lib/agents-chat.js', import.meta.url), 'utf8')
  assert.match(chat, /\['thumb', 'thumbnail', 'Thumbnail'\]/)
  assert.match(chat, /data-ed-thpick=/, 'pick another of the ideas drawn')
  assert.match(chat, /window\.fvThumbSteer\?\.\(note\)/, 'change it with a note')
  assert.match(chat, /window\.fvThumbAgentAgain\?\.\(\)/, 'draw new ideas')
  assert.match(chat, /window\.fvUploadChatImage\?\.\(f\); if \(url\) window\.fvUseOwnThumb\?\.\(url\)/, 'use your own picture')
})

test('Series works the same on every account: load errors said, YouTube looked up again, drafts kept per account, plan prices', async () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  // A failed load says what went wrong, never that series are switched off, and isn't asked again on every redraw.
  assert.match(src, /srData = \{ available: false, loadError: String\(e\?\.message/)
  assert.match(src, /srAt = Date\.now\(\) - 45000/)
  assert.match(src, /: srData\.loadError\n    \? `Couldn’t load your series[^\n]*\n    : 'Daily series aren’t switched on/)
  // YouTube is fetched fresh each time the Series page opens, its errors are shown, and Create looks again.
  assert.match(src, /Promise\.all\(\[loadSeries\(true\), loadYt\(\)\]\)\.then\(\(\) => render\(\{ keep: true \}\)\)/)
  assert.match(src, /Couldn’t load your YouTube channels/)
  assert.match(src, /data-bs-ytretry/)
  assert.match(src, /YouTube may have been connected since the steps loaded it[^\n]*\n    if \(!\(ytData\?\.accounts \|\| \[\]\)\.some\(\(x\) => !x\.needsReconnect\)\) \{\n      await loadYt\(\)/)
  // The unfinished wizard belongs to the account that started it; another account on the page starts clean.
  assert.match(src, /JSON\.stringify\(\{ who: whoKey\(\), draft, sdraft \}\)/)
  assert.match(src, /if \(!saved\.who \|\| saved\.who !== whoKey\(\)\) return false/)
  assert.match(src, /function forgetOtherAccount\(\)/)
  // While loading, the layout the account had last time: no series (or never loaded here) shows the hero, not empty cards.
  assert.match(src, /const empty = srData \? !rows\.length : lastSeriesCount\(\) <= 0/)
  assert.match(src, /localStorage\.setItem\(srCountKey\(\), String\(Object\.keys\(srData\?\.series \|\| \{\}\)\.length\)\)/)
  const page = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(page, /window\.brandStudio = initBrandStudio\(\{ root: document\.getElementById\('brand-root'\), getUser: \(\) => currentUser \}\)/)
  // The episode price on screen is the plan's, as the server charges it (lib/tubeops-mcp.js estimateFor).
  assert.match(src, /style: p\.visualStyle \|\| DEFAULT_STYLE, tier: epTier\(\) \}\)\)/)
  const { videoCost } = await import('../lib/setup-costs.js')
  const { estimateFor } = await import('../lib/tubeops-mcp.js')
  for (const tier of ['plus', 'pro', 'studio']) {
    const ch = { mode: 'cheapest', style: 'stickman_cartoon', characterUrl: '' }
    assert.equal(videoCost({ seconds: 600, mode: ch.mode, style: ch.style, tier }), estimateFor(ch, 'long_600', tier).credits, tier)
  }
  assert.ok(videoCost({ seconds: 600, tier: 'plus' }) < videoCost({ seconds: 600 }), 'pictures cost less on Plus')
})

test('the Series hero: headline and buttons on the left, the banner on the right, no prompt box or style cards', () => {
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  const hero = src.slice(src.indexOf('const heroHtml = `'), src.indexOf('</section>`', src.indexOf('const heroHtml = `')))
  assert.doesNotMatch(hero, /<form|<textarea|data-bs-hpick/, 'no prompt box or style cards')
  assert.match(hero, /data-bs-snew>\$\{ICO\.plus\}Create series<\/button>\$\{existing\}/)
  assert.match(hero, /<div class="bs-srb">[\s\S]*<p class="bs-srb-eyebrow">New · Daily series<\/p>/, 'a wide banner: words and buttons on the left')
  assert.match(src, /function srBannerCanvas\(\)[\s\S]*series-ep-/, 'the canvas shows our History Cartoon frames')
  for (const n of [1, 2, 3]) assert.ok(existsSync(new URL(`../assets/series-ep-${n}.jpg`, import.meta.url)), `episode frame ${n} ships`)
  assert.match(hero, /<span class="bs-sr-bots" aria-hidden="true">\$\{bots\.map\(\(b\) => botSvg\(b\)\)/, 'each step shows the agent bots that do it')
  const css = readFileSync(new URL('../lib/series-theme.js', import.meta.url), 'utf8')
  assert.match(css, /\.bs-sr-hero h1\{[^}]*font-family:'Lora'/, 'the headline uses the landing page’s heading font')
})
