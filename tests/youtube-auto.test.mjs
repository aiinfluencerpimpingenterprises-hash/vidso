import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// A pretend shared store (the Upstash form of lib/kv.js), so the jobs and settings really save and load.
process.env.UPSTASH_REDIS_REST_URL = 'https://kv.test'
process.env.UPSTASH_REDIS_REST_TOKEN = 'test-token'
const store = new Map()
const realFetch = globalThis.fetch
let otherFetch = async (url) => { throw new Error('unexpected request: ' + url) }
globalThis.fetch = async (url, opts = {}) => {
  if (String(url) !== 'https://kv.test') return otherFetch(url, opts)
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

const auto = await import('../lib/youtube-auto.js')
const { advanceRun, publicRun } = await import('../lib/video-run.js')

const OWNER = 'user-1'
const account = { channel_id: 'UC123', channel_title: 'My Channel', channel_thumb: '', access_token: 'old', refresh_token: 'refresh-1', expiry: 0 }
const doneRun = (over = {}) => ({
  id: 'run1', owner: OWNER, status: 'done', stage: 'done', origin: 'https://www.tubeops.pro', videoUrl: 'https://media.tubeops.pro/media/v.mp4', thumbUrl: 'https://media.tubeops.pro/media/t.png',
  settings: { channel: 'ch1', aspect: '16:9', topic: 'Lost cities', durationSeconds: 600 },
  script: { title: 'The Lost City Nobody Found', full_script: 'It vanished overnight. Nobody knows why. Here is what we found.', sections: [{ heading: 'Intro', text: 'It vanished overnight.' }] },
  ...over,
})

test('settings are off until turned on, and default to a daily 3 PM Eastern schedule', () => {
  const s = auto.normalizeAutoSettings({})
  assert.deepEqual(s, { on: false, account: '', mode: 'schedule', reviewPrivacy: 'private', time: '15:00', tz: 'America/New_York', thumbnail: true, approve: false, ifLate: 'post' })
  const bad = auto.normalizeAutoSettings({ on: 'yes', mode: 'everywhere', time: '25:00', tz: 'Mars/Base', reviewPrivacy: 'public' })
  assert.equal(bad.on, false)
  assert.equal(bad.mode, 'schedule')
  assert.equal(bad.time, '15:00')
  assert.equal(bad.tz, 'America/New_York')
  assert.equal(bad.reviewPrivacy, 'private') // "keep for review" can never mean public
})

test('scheduled videos get one daily slot each, in the channel’s time zone, daylight saving included', () => {
  const winterMorning = Date.parse('2026-12-05T12:00:00Z') // 7 AM in New York
  assert.equal(auto.nextSlot({ time: '15:00', tz: 'America/New_York' }, [], winterMorning), '2026-12-05T20:00:00.000Z')
  // That day is taken: the next day.
  assert.equal(auto.nextSlot({ time: '15:00', tz: 'America/New_York' }, ['2026-12-05T20:00:00.000Z'], winterMorning), '2026-12-06T20:00:00.000Z')
  // Too close to today's time: tomorrow.
  assert.equal(auto.nextSlot({ time: '15:00', tz: 'America/New_York' }, [], Date.parse('2026-12-05T19:50:00Z')), '2026-12-06T20:00:00.000Z')
  // Summer time is an hour different in UTC.
  assert.equal(auto.nextSlot({ time: '15:00', tz: 'America/New_York' }, [], Date.parse('2026-07-01T12:00:00Z')), '2026-07-01T19:00:00.000Z')
  assert.equal(auto.nextSlot({ time: '09:30', tz: 'Asia/Kolkata' }, [], Date.parse('2026-12-05T00:00:00Z')), '2026-12-05T04:00:00.000Z')
})

test('each mode uploads with the right privacy; a publish time keeps the video private until then', () => {
  assert.deepEqual(auto.uploadPlan(auto.normalizeAutoSettings({ mode: 'now' })), { privacy: 'public', publishAt: '' })
  assert.deepEqual(auto.uploadPlan(auto.normalizeAutoSettings({ mode: 'review', reviewPrivacy: 'unlisted' })), { privacy: 'unlisted', publishAt: '' })
  assert.deepEqual(auto.uploadPlan(auto.normalizeAutoSettings({ mode: 'schedule' }), '2026-12-06T20:00:00.000Z'), { privacy: 'private', publishAt: '2026-12-06T20:00:00.000Z' })
  const body = auto.uploadBody({ title: 't', description: 'd', tags: ['a'], privacy: 'public', publishAt: '2026-12-06T20:00:00.000Z' })
  assert.equal(body.status.privacyStatus, 'private')
  assert.equal(body.status.publishAt, '2026-12-06T20:00:00.000Z')
  assert.equal(body.status.selfDeclaredMadeForKids, false)
  assert.equal(body.status.containsSyntheticMedia, true)
  assert.equal(auto.uploadBody({ title: 't', description: 'd', tags: [], privacy: 'public' }).status.publishAt, undefined)
})

test('a 9:16 video goes up marked as a Short; a long video does not', () => {
  const short = auto.youtubeText(doneRun({ settings: { aspect: '9:16' } }), { description: 'About a lost city.', tags: ['lost city'] })
  assert.match(short.title, / #Shorts$/)
  assert.match(short.description, /#Shorts$/)
  assert.ok(short.tags.includes('shorts'))
  const long = auto.youtubeText(doneRun(), { description: 'About a lost city.\n\n0:00 Intro', tags: ['lost city'] })
  assert.doesNotMatch(long.title + long.description, /#Shorts/)
  assert.match(long.description, /0:00 Intro/)
  // No description came back: the opening of the script stands in.
  assert.match(auto.youtubeText(doneRun(), {}).description, /^It vanished overnight\./)
})

test('failures: quota waits for midnight Pacific, an expired connection asks to reconnect, bad moments retry', () => {
  const now = Date.parse('2026-12-05T20:00:00Z') // noon Pacific
  const quota = auto.failurePlan({ status: 403, reason: 'quotaExceeded' }, 1, now)
  assert.equal(quota.retry, true)
  assert.equal(new Date(quota.at).toISOString(), '2026-12-06T08:10:00.000Z') // 00:10 Pacific (PST)
  const reconnect = auto.failurePlan({ status: 401, code: 'reconnect' }, 1, now)
  assert.equal(reconnect.retry, false)
  assert.equal(reconnect.needsReconnect, true)
  const busy = auto.failurePlan({ status: 503 }, 1, now)
  assert.equal(busy.retry, true)
  assert.equal(busy.at, now + 2 * 60000)
  assert.equal(auto.failurePlan({ status: 503 }, auto.MAX_TRIES, now).retry, false)
  assert.equal(auto.failurePlan({ status: 400, message: 'Bad title' }, 1, now).retry, false)
})

/** Railway and YouTube as the upload sees them. */
function fakeWorld({ lose = false } = {}) {
  const calls = { files: [], youtube: [] }
  const files = async (path, body) => {
    calls.files.push({ path, body })
    if (path === 'auto-size') return { size: 1234 }
    if (path === 'auto-youtube') {
      if (lose) throw Object.assign(new Error('timeout'), { status: 503 })
      return { ok: true, status: 200, data: { id: 'vid42', status: { privacyStatus: 'private' } } }
    }
    if (path === 'auto-thumbnail') return { ok: true, status: 200, data: {} }
    throw new Error('unknown ' + path)
  }
  const fetchImpl = async (url, opts) => {
    calls.youtube.push({ url: String(url), opts })
    if (String(url).includes('/videos?uploadType=resumable')) return new Response('{}', { status: 200, headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc' } })
    if (String(url).includes('/thumbnails/set')) return new Response('{}', { status: 200, headers: { location: 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set?upload_id=t1' } })
    if (String(url).includes('upload_id=abc')) return new Response(JSON.stringify({ id: 'vid42', status: { privacyStatus: 'private' } }), { status: 201 })
    throw new Error('unexpected ' + url)
  }
  return { calls, files, fetchImpl }
}

async function runAll(id, key, deps, steps = 6) {
  let out
  for (let i = 0; i < steps; i++) out = await auto.processUpload(id, key, { lock: async () => true, unlock: async () => true, kick: async () => {}, refresh: async (r) => ({ ...r, access_token: 'fresh', expiry: Date.now() + 3600e3 }), describe: async () => ({ description: 'A city that vanished.\n\n0:00 Intro', tags: ['lost city'] }), ...deps })
  return out
}

test('a finished video on a scheduled channel uploads by itself with its thumbnail, as nobody', async () => {
  store.clear()
  otherFetch = async () => new Response('{}') // the kick to start the job's own request
  assert.equal(await auto.rememberAccount(OWNER, account), true)
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123', mode: 'schedule', time: '15:00', tz: 'America/New_York' })
  // The stored account is sealed, never the token in the clear.
  assert.doesNotMatch(store.get('yt-accounts:' + OWNER), /refresh-1/)
  assert.deepEqual((await auto.listAccounts(OWNER)).map((a) => a.id), ['UC123'])

  // One pretend clock for the whole story, so the test passes on any real date.
  const now = Date.parse('2026-12-05T12:00:00Z')
  const run = doneRun()
  store.set('vrun:run1', JSON.stringify(run))
  const job = await auto.enqueueAutoUpload(run, { now })
  assert.equal(job.status, 'waiting')
  assert.equal((await auto.enqueueAutoUpload(run, { now })).key, job.key) // filed once

  const w = fakeWorld()
  const out = await runAll('run1', job.key, { files: w.files, fetchImpl: w.fetchImpl, now: () => now })
  assert.equal(out.body.status, 'scheduled')
  assert.equal(out.body.publishAt, '2026-12-05T20:00:00.000Z')
  assert.equal(out.body.url, 'https://www.youtube.com/watch?v=vid42')
  assert.equal(out.body.thumbnail, 'set')
  const start = w.calls.youtube.find((c) => c.url.includes('/videos?uploadType=resumable'))
  assert.equal(start.opts.headers.Authorization, 'Bearer fresh')
  const sent = JSON.parse(start.opts.body)
  assert.equal(sent.snippet.title, 'The Lost City Nobody Found')
  assert.match(sent.snippet.description, /0:00 Intro/)
  assert.equal(sent.status.publishAt, '2026-12-05T20:00:00.000Z')
  // Railway only gets the saved video's link and YouTube's one-time address: never the YouTube sign-in.
  for (const c of w.calls.files) assert.doesNotMatch(JSON.stringify(c.body), /fresh|refresh-1/)
  assert.equal(w.calls.files.find((c) => c.path === 'auto-thumbnail').body.url, run.thumbUrl)

  // The next video of this channel gets the next day.
  const run2 = doneRun({ id: 'run2' })
  store.set('vrun:run2', JSON.stringify(run2))
  const job2 = await auto.enqueueAutoUpload(run2, { now })
  const out2 = await runAll('run2', job2.key, { files: w.files, fetchImpl: w.fetchImpl, now: () => now })
  assert.equal(out2.body.publishAt, '2026-12-06T20:00:00.000Z')

  // Only the owner sees or retries it.
  assert.deepEqual(Object.keys(await auto.jobsFor(OWNER, ['run1', 'run2'])), ['run1', 'run2'])
  assert.deepEqual(await auto.jobsFor('someone-else', ['run1']), {})
  await assert.rejects(auto.retryJob('someone-else', 'run1'), /No upload/)
})

test('a Short goes up public right away as a Short, without a custom thumbnail', async () => {
  store.clear()
  await auto.rememberAccount(OWNER, account)
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123', mode: 'now' })
  const run = doneRun({ id: 'short1', settings: { channel: 'ch1', aspect: '9:16', topic: 'x' } })
  store.set('vrun:short1', JSON.stringify(run))
  const job = await auto.enqueueAutoUpload(run)
  const w = fakeWorld()
  const out = await runAll('short1', job.key, { files: w.files, fetchImpl: w.fetchImpl })
  assert.equal(out.body.status, 'uploaded')
  assert.equal(out.body.url, 'https://www.youtube.com/shorts/vid42')
  assert.equal(out.body.thumbnail, 'none')
  const sent = JSON.parse(w.calls.youtube[0].opts.body)
  assert.equal(sent.status.privacyStatus, 'public')
  assert.match(sent.snippet.title, /#Shorts/)
  assert.ok(!w.calls.files.some((c) => c.path === 'auto-thumbnail'))
})

test('a channel that is off, or a video without a link, files nothing', async () => {
  store.clear()
  await auto.saveAutoSettings(OWNER, 'ch1', { on: false, account: 'UC123' })
  assert.equal(await auto.enqueueAutoUpload(doneRun()), null)
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123' })
  assert.equal(await auto.enqueueAutoUpload(doneRun({ videoUrl: '' })), null)
  assert.equal(await auto.enqueueAutoUpload(doneRun({ status: 'error' })), null)
})

test('when the upload’s answer is lost, YouTube is asked how it went instead of uploading twice', async () => {
  store.clear()
  otherFetch = async () => new Response('{}')
  await auto.rememberAccount(OWNER, account)
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123', mode: 'review' })
  const run = doneRun({ id: 'lost1' })
  store.set('vrun:lost1', JSON.stringify(run))
  const job = await auto.enqueueAutoUpload(run)
  const w = fakeWorld({ lose: true })
  let t = Date.now()
  const out = await runAll('lost1', job.key, { files: w.files, fetchImpl: w.fetchImpl, now: () => t }, 3)
  assert.equal(out.status, 202) // still "uploading": left alone while it may be going up
  assert.equal((await auto.loadJob('lost1')).status, 'uploading')
  // Later (the minute job), the stored job is old enough to check.
  const stale = JSON.parse(store.get('ytup:lost1'))
  stale.updated = Date.now() - 7 * 60000
  store.set('ytup:lost1', JSON.stringify(stale))
  const after = await runAll('lost1', job.key, { files: w.files, fetchImpl: w.fetchImpl }, 2)
  assert.equal(after.body.status, 'uploaded')
  assert.equal(after.body.privacy, 'private')
  assert.equal(w.calls.files.filter((c) => c.path === 'auto-youtube').length, 1) // sent once
})

test('an expired YouTube connection fails with the reason, flags the account, and Retry starts it again', async () => {
  store.clear()
  otherFetch = async () => new Response('{}')
  await auto.rememberAccount(OWNER, account)
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123', mode: 'now' })
  const run = doneRun({ id: 'exp1' })
  store.set('vrun:exp1', JSON.stringify(run))
  const job = await auto.enqueueAutoUpload(run)
  const w = fakeWorld()
  const refused = async () => { throw Object.assign(new Error('expired'), { code: 'reconnect', status: 401 }) }
  const out = await runAll('exp1', job.key, { files: w.files, fetchImpl: w.fetchImpl, refresh: refused }, 3)
  assert.equal(out.body.status, 'failed')
  assert.equal(out.body.needsReconnect, true)
  assert.match(out.body.error, /Connect the channel again/)
  assert.equal((await auto.listAccounts(OWNER))[0].needsReconnect, true)
  // Connecting again replaces the flagged copy; Retry then uploads.
  await auto.rememberAccount(OWNER, account)
  const retried = await auto.retryJob(OWNER, 'exp1')
  assert.equal(retried.status, 'waiting')
  const done = await runAll('exp1', job.key, { files: w.files, fetchImpl: w.fetchImpl }, 3)
  assert.equal(done.body.status, 'uploaded')
})

test('the minute job only starts uploads that are due', async () => {
  store.clear()
  const kicked = []
  otherFetch = async (url) => { kicked.push(String(url)); return new Response('{}') }
  const now = Date.now()
  store.set('ytup-active', JSON.stringify({ a: now, b: now, c: now }))
  store.set('ytup:a', JSON.stringify({ runId: 'a', status: 'waiting', nextAt: now - 1, origin: 'https://www.tubeops.pro', key: 'k' }))
  store.set('ytup:b', JSON.stringify({ runId: 'b', status: 'waiting', nextAt: now + 3600e3, origin: 'https://www.tubeops.pro', key: 'k' }))
  store.set('ytup:c', JSON.stringify({ runId: 'c', status: 'uploaded', origin: 'https://www.tubeops.pro', key: 'k' }))
  const out = await auto.sweepUploads(now)
  assert.equal(out.uploadsStarted, 1)
  assert.deepEqual(kicked, ['https://www.tubeops.pro/api/youtube/auto-work?id=a&k=k'])
  assert.deepEqual(Object.keys(JSON.parse(store.get('ytup-active'))).sort(), ['a', 'b'])
})

/** A run's io for the thumb stage: the user's own calls, answered here. */
function thumbIo(answers) {
  const calls = []
  let t = Date.now()
  return {
    calls,
    io: {
      call: async (base, method, path, body) => { calls.push(path); const a = answers[path]; if (a instanceof Error) throw a; return typeof a === 'function' ? a(body) : a },
      now: () => t,
      sleep: async (ms) => { t += ms },
      budgetMs: 200000,
      falKey: '',
    },
  }
}

test('a channel on automatic uploads gets its thumbnail drawn on the server before the video is called done', async () => {
  otherFetch = async () => { throw new Error('offline') } // the thumbnail brief falls back without the model
  const run = { id: 'r', status: 'running', stage: 'save', settings: { aspect: '16:9', topic: 'x', visual: {} }, script: { title: 'T', sections: [] }, scenes: [{ image: 'https://v3.fal.media/files/s.png' }], log: [], crew: {}, renderJobId: 'job-1', ytThumb: true, steps: 0 }
  const { io, calls } = thumbIo({
    '/api/generate/image': { statusUrl: 'https://queue.fal.run/x/status', responseUrl: 'https://queue.fal.run/x', handle: 'h' },
    '/api/generate/image-status': { done: true, urls: ['https://v3.fal.media/files/thumb.png'] },
    '/api/generate/image-save': { items: [{ storage_url: 'https://media.tubeops.pro/media/thumb.png' }] },
  })
  io.saveRender = async () => 'https://media.tubeops.pro/media/v.mp4'
  await advanceRun(run, io)
  assert.equal(run.stage, 'thumb')
  assert.equal(run.status, 'running')
  await advanceRun(run, io)
  assert.equal(run.status, 'done')
  assert.equal(run.thumbUrl, 'https://media.tubeops.pro/media/thumb.png')
  assert.equal(publicRun(run).thumbUrl, run.thumbUrl)
  assert.deepEqual(calls, ['/api/generate/image', '/api/generate/image-status', '/api/generate/image-save'])
})

test('no credits for the thumbnail still finishes the video; a Short or a channel not on auto skips it', async () => {
  otherFetch = async () => { throw new Error('offline') }
  const base = () => ({ id: 'r', status: 'running', stage: 'thumb', videoUrl: 'https://m/v.mp4', settings: { aspect: '16:9', topic: 'x', visual: {} }, script: { title: 'T', sections: [] }, scenes: [], log: [], crew: {}, ytThumb: true, steps: 0 })
  const run = base()
  const { io } = thumbIo({ '/api/generate/image': Object.assign(new Error('No credits'), { status: 402 }) })
  await advanceRun(run, io)
  assert.equal(run.status, 'done')
  assert.equal(run.thumbUrl, undefined)

  for (const r of [{ ...base(), stage: 'save', settings: { aspect: '9:16', visual: {} } }, { ...base(), stage: 'save', ytThumb: false }]) {
    const x = thumbIo({})
    x.io.saveRender = async () => 'https://m/v.mp4'
    await advanceRun(r, x.io)
    assert.equal(r.status, 'done')
    assert.deepEqual(x.calls, [])
  }
})

test('the app and the site are wired up', () => {
  const api = readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  // The upload steps run with nobody signed in: their route comes before the sign-in check.
  assert.ok(api.indexOf("sub === 'auto-work'") < api.indexOf('await requireUser(req))'))
  for (const r of ["sub === 'auto'", "sub === 'auto-status'", "sub === 'auto-retry'", "sub === 'auto-upload'"]) assert.ok(api.indexOf(r) > api.indexOf('await requireUser(req))'), r)
  assert.match(api, /keepAccountOnServer\(bridge\.token, rec\)/)
  const runs = readFileSync(new URL('../lib/runs-api.js', import.meta.url), 'utf8')
  assert.match(runs, /enqueueAutoUpload\(run\)/)
  assert.match(runs, /sweepUploads\(\)/)
  const studio = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(studio, /data-bs-yt /)
  assert.match(studio, /data-bs-yretry/)
  assert.match(studio, /Keep for review/)
})

test('Approve before posting: a finished video waits for the creator, who can change its title and thumbnail', async () => {
  store.clear()
  otherFetch = async () => new Response('{}')
  await auto.rememberAccount(OWNER, account)
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123', mode: 'schedule', time: '15:00', tz: 'America/New_York', approve: true })
  const now = Date.parse('2026-12-05T12:00:00Z')
  const run = doneRun()
  store.set('vrun:run1', JSON.stringify(run))
  const job = await auto.enqueueAutoUpload(run, { now })
  assert.equal(job.status, 'awaiting')
  assert.equal(job.deadline, Date.parse('2026-12-05T20:00:00Z'), 'answered by its publish time')
  assert.equal(job.ifLate, 'post')
  // Nothing goes to YouTube while it waits, however often it's looked at.
  const w = fakeWorld()
  const held = await runAll('run1', job.key, { files: w.files, fetchImpl: w.fetchImpl, now: () => now + 3600e3 })
  assert.equal(held.body.status, 'awaiting')
  assert.equal(w.calls.youtube.length, 0)
  // Only the owner can approve it.
  await assert.rejects(auto.approveJob('someone-else', 'run1', {}), /No upload/)
  await assert.rejects(auto.setReviewThumb(OWNER, 'run1', 'javascript:alert(1)'), /can’t be used/)
  await auto.setReviewThumb(OWNER, 'run1', 'https://pub-x.r2.dev/thumb-new.jpg')
  const ok = await auto.approveJob(OWNER, 'run1', { title: 'A Better Title' })
  assert.equal(ok.status, 'waiting')
  const out = await runAll('run1', job.key, { files: w.files, fetchImpl: w.fetchImpl, now: () => now + 3600e3 })
  assert.equal(out.body.status, 'scheduled')
  assert.equal(out.body.publishAt, '2026-12-05T20:00:00.000Z', 'still posts at its time')
  const sent = JSON.parse(w.calls.youtube.find((c) => c.url.includes('/videos?uploadType=resumable')).opts.body)
  assert.equal(sent.snippet.title, 'A Better Title')
  assert.equal(w.calls.files.find((c) => c.path === 'auto-thumbnail').body.url, 'https://pub-x.r2.dev/thumb-new.jpg')
  await assert.rejects(auto.approveJob(OWNER, 'run1', {}), /already gone to YouTube/)
})

test('Approve before posting: not answered by its post time, it goes up anyway at once, or is skipped', async () => {
  store.clear()
  otherFetch = async () => new Response('{}')
  await auto.rememberAccount(OWNER, account)
  const now = Date.parse('2026-12-05T12:00:00Z')
  const late = Date.parse('2026-12-05T20:01:00Z')
  const w = fakeWorld()
  // Post anyway: public straight away, without taking tomorrow's slot.
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123', mode: 'schedule', time: '15:00', tz: 'America/New_York', approve: true, ifLate: 'post' })
  store.set('vrun:run1', JSON.stringify(doneRun()))
  const a = await auto.enqueueAutoUpload(doneRun(), { now })
  const posted = await runAll('run1', a.key, { files: w.files, fetchImpl: w.fetchImpl, now: () => late })
  assert.equal(posted.body.status, 'uploaded')
  assert.equal(posted.body.late, 'posted')
  const sent = JSON.parse(w.calls.youtube.find((c) => c.url.includes('/videos?uploadType=resumable')).opts.body)
  assert.equal(sent.status.privacyStatus, 'public')
  // Skip: never goes to YouTube.
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123', mode: 'schedule', time: '15:00', tz: 'America/New_York', approve: true, ifLate: 'skip' })
  store.set('vrun:run2', JSON.stringify(doneRun({ id: 'run2' })))
  const b = await auto.enqueueAutoUpload(doneRun({ id: 'run2' }), { now })
  const before = w.calls.youtube.length
  const skipped = await runAll('run2', b.key, { files: w.files, fetchImpl: w.fetchImpl, now: () => late })
  assert.equal(skipped.body.status, 'skipped')
  assert.equal(skipped.body.late, 'skipped')
  assert.equal(w.calls.youtube.length, before)
  // The creator can also skip one themselves.
  store.set('vrun:run3', JSON.stringify(doneRun({ id: 'run3' })))
  await auto.enqueueAutoUpload(doneRun({ id: 'run3' }), { now })
  assert.equal((await auto.skipJob(OWNER, 'run3')).status, 'skipped')
  // "Keep for review" private uploads are a review already: they never wait.
  await auto.saveAutoSettings(OWNER, 'ch1', { on: true, account: 'UC123', mode: 'review', reviewPrivacy: 'private', approve: true })
  store.set('vrun:run4', JSON.stringify(doneRun({ id: 'run4' })))
  assert.equal((await auto.enqueueAutoUpload(doneRun({ id: 'run4' }), { now })).status, 'waiting')
})
