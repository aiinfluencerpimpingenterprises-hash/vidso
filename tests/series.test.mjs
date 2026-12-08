import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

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
  assert.match(api, /if \(sub === 'series' && \(req\.method === 'GET' \|\| req\.method === 'POST'\)\) return handleSeries\(req, res, user\)/)
  assert.match(api, /series = await sweepSeries\(seriesDeps\(\{ origin: requestOrigin\(req\), ideas: ideasFor \}\)\)/)
  const page = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(page, /\$\{srData\?\.available \? `<button type="button" class="bs-btn" data-bs-series/, 'the button only shows where series can run')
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
