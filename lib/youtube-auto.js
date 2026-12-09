/**
 * Automatic YouTube uploads: a creator links a YouTube channel to a TubeOps channel once, and every video that
 * channel finishes on the server goes to YouTube by itself, with its title, description (with chapters), tags and
 * thumbnail. Shorts (9:16) are marked as Shorts. Nobody needs a tab open.
 *
 * Why it works with no tab: a server run (lib/runs-api.js) only holds the user's TubeOps sign-in, which lasts about
 * an hour. Uploads can't depend on it, so:
 *   - Every connected YouTube account is also kept here, sealed (encryptRecord), with its Google refresh token:
 *     KV `yt-accounts:<owner>` = { [youtubeChannelId]: sealed record }. Google gives a new access token from it
 *     whenever one is needed.
 *   - Railway sends the video and thumbnail to YouTube's one-time upload addresses with only the gate secret
 *     (POST /api/files/auto-youtube, /auto-thumbnail): Railway never sees a YouTube sign-in, and the files never
 *     pass through the website's host.
 *   - Scheduled videos are uploaded straight away as private with a publish time (status.publishAt): YouTube
 *     publishes them itself, so nothing has to run at that hour.
 *
 * Records (Supabase KV):
 *   yt-auto:<owner>            { [tubeopsChannelId]: settings }        what each channel does
 *   ytauto-slots:<owner>:<ch>  [publishAt ISO, …]                      publish times already given out
 *   ytup:<runId>               the upload job for one video
 *   ytup-active                { runId: at } jobs not finished, for the every-minute job
 *
 * Approve before posting (settings.approve): a finished video waits as status 'awaiting' until the creator approves
 * it in the app (title and thumbnail can be changed first) or skips it. If nobody answers by its deadline (its
 * publish time; 24 hours for a video that would go up right away), settings.ifLate decides: 'post' it anyway, at
 * once, or 'skip' it.
 */
import { randomBytes } from 'node:crypto'
import { kvDel, kvGetJson, kvLock, kvSetJsonTtl } from './kv.js'
import { decryptRecord, encryptRecord, ensureAccessToken, sanitizeDescription, sanitizeTags, sanitizeTitle, YT_DEFAULT_TAGS } from './youtube.js'
import { gateSecretHeader } from './gate-run.js'
import { describeRun, scriptText } from './run-extras.js'
import { musicCredit, trackForUrl } from './music-library.js'

const UPSTREAM = process.env.UPSTREAM_API || 'https://vibrant-patience-production-a7f0.up.railway.app'
const YEAR = 400 * 24 * 3600
const JOB_TTL = 60 * 24 * 3600
const ACTIVE_KEY = 'ytup-active'
const LOCK_SECONDS = 330 // longer than one function can run
const accountsKey = (owner) => 'yt-accounts:' + owner
const settingsKey = (owner) => 'yt-auto:' + owner
const slotsKey = (owner, ch) => `ytauto-slots:${owner}:${ch}`
const jobKey = (id) => 'ytup:' + id
const lockKey = (id) => 'ytup-lock:' + id

export const AUTO_MODES = ['now', 'schedule', 'review']
// Peak US viewing: 3pm Eastern (noon Pacific) is when most guides say to publish, so a video is indexed by the evening.
export const DEFAULT_TIME = '15:00'
export const DEFAULT_TZ = 'America/New_York'
export const MAX_TRIES = 5
const RETRY_WAITS_MIN = [2, 5, 15, 60, 180]
const UPLOADING_STALE_MS = 6 * 60 * 1000 // longer than one upload step can run: after this, ask YouTube how it went

// ---------------------------------------------------------------- settings

const validTz = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: String(tz) }); return !!tz } catch (_) { return false } }

/** One channel's settings, always complete and safe. Off unless the creator turned it on. */
export function normalizeAutoSettings(s = {}) {
  const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s?.time || '')) ? String(s.time) : DEFAULT_TIME
  return {
    on: s?.on === true,
    account: String(s?.account || '').slice(0, 64), // the YouTube channel id it uploads to
    mode: AUTO_MODES.includes(s?.mode) ? s.mode : 'schedule',
    reviewPrivacy: s?.reviewPrivacy === 'unlisted' ? 'unlisted' : 'private',
    time,
    tz: validTz(s?.tz) ? String(s.tz) : DEFAULT_TZ,
    thumbnail: s?.thumbnail !== false,
    approve: s?.approve === true,
    ifLate: s?.ifLate === 'skip' ? 'skip' : 'post',
  }
}

export async function loadAutoSettings(owner) {
  const all = (await kvGetJson(settingsKey(owner))) || {}
  return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, normalizeAutoSettings(v)]))
}

export async function autoSettingsFor(owner, channelId) {
  if (!owner || !channelId) return null
  const s = (await loadAutoSettings(owner))[channelId]
  return s?.on && s.account ? s : null
}

export async function saveAutoSettings(owner, channelId, settings) {
  const id = String(channelId || '').slice(0, 80)
  if (!id) throw Object.assign(new Error('Say which channel.'), { status: 400 })
  const all = (await kvGetJson(settingsKey(owner))) || {}
  all[id] = normalizeAutoSettings(settings)
  if (!(await kvSetJsonTtl(settingsKey(owner), all, YEAR))) throw Object.assign(new Error('Could not save. Try again.'), { status: 503 })
  return all[id]
}

// ---------------------------------------------------------------- connected YouTube accounts (server copy)

/** Keep a server copy of a connected YouTube account, so uploads work while the creator is away. */
export async function rememberAccount(owner, rec) {
  if (!owner || !rec?.channel_id || !rec.refresh_token) return false
  const all = (await kvGetJson(accountsKey(owner))) || {}
  const keep = { ...rec }
  delete keep._file_id
  delete keep.needs_reconnect
  delete keep.needs_reconnect_at
  all[rec.channel_id] = encryptRecord(keep)
  return kvSetJsonTtl(accountsKey(owner), all, YEAR)
}

export async function forgetAccount(owner, channelId) {
  const all = (await kvGetJson(accountsKey(owner))) || {}
  if (channelId) delete all[channelId]
  else for (const k of Object.keys(all)) delete all[k]
  return kvSetJsonTtl(accountsKey(owner), all, YEAR)
}

export async function loadAccount(owner, channelId) {
  const all = (await kvGetJson(accountsKey(owner))) || {}
  if (!all[channelId]) return null
  try { return decryptRecord(all[channelId]) } catch (_) { return null }
}

async function saveAccount(owner, rec) {
  const all = (await kvGetJson(accountsKey(owner))) || {}
  all[rec.channel_id] = encryptRecord(rec)
  return kvSetJsonTtl(accountsKey(owner), all, YEAR)
}

/** The accounts as the app sees them: never a token. */
export async function listAccounts(owner) {
  const all = (await kvGetJson(accountsKey(owner))) || {}
  const out = []
  for (const sealed of Object.values(all)) {
    try {
      const r = decryptRecord(sealed)
      out.push({ id: r.channel_id, title: r.channel_title || 'YouTube channel', thumb: r.channel_thumb || '', needsReconnect: !!r.needs_reconnect })
    } catch (_) {}
  }
  return out
}

// ---------------------------------------------------------------- publish times

/** Minutes a time zone is ahead of UTC at a moment. */
function tzOffsetMin(ts, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ts)).map((p) => [p.type, p.value]))
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second)
  return Math.round((asUtc - Math.floor(ts / 1000) * 1000) / 60000)
}

/** The moment it is `hh:mm` on a calendar day in a time zone (daylight saving included). */
export function zonedTime(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  let at = guess - tzOffsetMin(guess, tz) * 60000
  at = guess - tzOffsetMin(at, tz) * 60000
  return at
}

export function calendarDay(ts, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]))
  return { y: +p.year, m: +p.month, d: +p.day }
}

/**
 * The next free daily publish time: the set time on the first day that is at least 20 minutes away (YouTube needs
 * a little time to process) and has no other video of this channel. `taken` holds publish times already given out.
 */
export function nextSlot({ time = DEFAULT_TIME, tz = DEFAULT_TZ } = {}, taken = [], now = Date.now()) {
  const [hh, mm] = String(time).split(':').map(Number)
  const takenDays = new Set(taken.map((t) => { const c = calendarDay(Date.parse(t), tz); return `${c.y}-${c.m}-${c.d}` }))
  const start = calendarDay(now, tz)
  for (let i = 0; i < 400; i++) {
    const noon = Date.UTC(start.y, start.m - 1, start.d + i, 12)
    const day = calendarDay(noon, tz)
    const at = zonedTime(day.y, day.m, day.d, hh, mm, tz)
    if (at < now + 20 * 60000) continue
    if (takenDays.has(`${day.y}-${day.m}-${day.d}`)) continue
    return new Date(at).toISOString()
  }
  return new Date(now + 24 * 3600000).toISOString()
}

async function takeSlot(owner, channel, settings, now = Date.now()) {
  const taken = ((await kvGetJson(slotsKey(owner, channel))) || []).filter((t) => Date.parse(t) > now - 3600000)
  const at = nextSlot(settings, taken, now)
  await kvSetJsonTtl(slotsKey(owner, channel), [...taken, at].slice(-60), YEAR)
  return at
}

/** Privacy and publish time for an upload under these settings. */
export function uploadPlan(settings, publishAt = '') {
  if (settings.mode === 'now') return { privacy: 'public', publishAt: '' }
  if (settings.mode === 'review') return { privacy: settings.reviewPrivacy, publishAt: '' }
  return { privacy: 'private', publishAt } // YouTube makes it public at publishAt
}

// ---------------------------------------------------------------- what goes up

export const isShort = (run) => run?.settings?.aspect === '9:16'

/** Title, description and tags for YouTube. A Short gets #Shorts so YouTube files it with Shorts. */
export function youtubeText(run, publish = {}) {
  const short = isShort(run)
  let title = sanitizeTitle(publish.title || run.script?.title || run.settings?.topic || 'TubeOps video')
  if (short && !/#shorts\b/i.test(title) && Array.from(title).length <= 100 - 8) title += ' #Shorts'
  let description = String(publish.description || '').trim()
  if (!description) {
    // The publish agent failed: the opening of the script is a fair description, and never worth a failed upload.
    description = scriptText(run.script).split(/(?<=[.!?])\s+/).slice(0, 3).join(' ').slice(0, 600)
  }
  if (short && !/#shorts\b/i.test(description)) description = (description ? description + '\n\n' : '') + '#Shorts'
  // Music from the library needs its credit in the description (CC BY 4.0, lib/music-library.js): it goes last and is
  // never cut off, so the text before it is shortened to leave room.
  const credit = musicCredit(trackForUrl(run.settings?.music?.url))
  if (credit) description = (description ? description.slice(0, 4300) + '\n\n' : '') + credit
  const tags = sanitizeTags([...(publish.tags || []), ...(short ? ['shorts'] : [])])
  return { title, description: sanitizeDescription(description, 'Made with TubeOps'), tags: tags.length ? tags : YT_DEFAULT_TAGS }
}

// ---------------------------------------------------------------- jobs

export const loadJob = (id) => kvGetJson(jobKey(String(id || '')))
const saveJob = (job) => kvSetJsonTtl(jobKey(job.runId), { ...job, updated: Date.now() }, JOB_TTL)

async function trackActive(id, on = true) {
  const map = (await kvGetJson(ACTIVE_KEY)) || {}
  if (on) map[id] = Date.now()
  else delete map[id]
  await kvSetJsonTtl(ACTIVE_KEY, map, JOB_TTL)
}

/**
 * A run just finished: if its channel uploads by itself, file the upload. Returns the job, or null.
 * Called once per run (lib/runs-api.js, when a step leaves the run done); filing twice keeps the first job.
 */
export async function enqueueAutoUpload(run, { now = Date.now() } = {}) {
  if (run?.status !== 'done' || !run.videoUrl || !run.owner) return null
  const settings = await autoSettingsFor(run.owner, run.settings?.channel)
  if (!settings) return null
  // A series episode made with Make now goes up as it asked, not into the daily schedule's next slot.
  const extra = run.series?.now ? run.series.post || 'private' : ''
  if (extra === 'none') return null
  const had = await loadJob(run.id)
  if (had) return had
  const mode = extra === 'public' ? 'now' : extra ? 'review' : settings.mode
  // Approve before posting: hold it for the creator, unless it's only going up private for review anyway.
  const hold = settings.approve && !(mode === 'review' && (extra === 'private' || settings.reviewPrivacy === 'private'))
  const job = {
    runId: run.id,
    owner: run.owner,
    channel: run.settings.channel,
    account: settings.account,
    mode,
    ...(extra === 'private' ? { reviewPrivacy: 'private' } : {}),
    status: hold ? 'awaiting' : 'waiting', // awaiting | waiting | uploading | uploaded | scheduled | failed | skipped
    tries: 0,
    nextAt: now,
    error: '',
    origin: run.origin || '',
    key: randomBytes(18).toString('base64url'),
    created: now,
  }
  if (hold) {
    job.deadline = await reviewDeadline(run.owner, job.channel, settings, mode, now)
    job.nextAt = job.deadline
    job.ifLate = settings.ifLate
  }
  if (!(await saveJob(job))) return null
  await trackActive(run.id)
  if (!hold) await kickUpload(job)
  return job
}

/** When a held video must be answered by: its publish slot on a schedule, else a day. */
async function reviewDeadline(owner, channel, settings, mode, now) {
  if (mode !== 'schedule') return now + 24 * 3600000
  const taken = ((await kvGetJson(slotsKey(owner, channel))) || []).filter((t) => Date.parse(t) > now - 3600000)
  return Date.parse(nextSlot(settings, taken, now))
}

const ownedJob = async (owner, runId) => {
  const job = await loadJob(runId)
  if (!job || job.owner !== owner) throw Object.assign(new Error('No upload for that video.'), { status: 404 })
  return job
}
const notAwaiting = (job) => Object.assign(new Error(job.status === 'skipped' ? 'This video was skipped.' : 'This video has already gone to YouTube.'), { status: 409, upload: publicJob(job) })

/** A thumbnail TubeOps can send: its own storage or fal's (Railway checks again). */
const okThumb = (u) => /^https:\/\/[^\s]+$/.test(String(u || '')) && String(u).length < 1200

/**
 * The creator approved a held video: it goes up now, with the title and thumbnail they chose (empty: as made).
 */
export async function approveJob(owner, runId, { title = '', thumbUrl = '' } = {}) {
  const job = await ownedJob(owner, runId)
  if (job.status !== 'awaiting') throw notAwaiting(job)
  const t = sanitizeTitle(String(title || '').trim())
  if (String(title || '').trim()) job.title = t
  if (thumbUrl) {
    if (!okThumb(thumbUrl)) throw Object.assign(new Error('That thumbnail can’t be used.'), { status: 400 })
    job.thumbUrl = String(thumbUrl)
  }
  Object.assign(job, { status: 'waiting', nextAt: 0, approvedAt: Date.now(), error: '' }) // due at once
  await saveJob(job)
  await trackActive(job.runId)
  await kickUpload(job)
  return publicJob(job)
}

/** The creator chose not to post a held video. */
export async function skipJob(owner, runId) {
  const job = await ownedJob(owner, runId)
  if (job.status !== 'awaiting') throw notAwaiting(job)
  Object.assign(job, { status: 'skipped', error: '', skippedBy: 'you' })
  await saveJob(job)
  await trackActive(job.runId, false)
  return publicJob(job)
}

/** Keep a new thumbnail on a held video (drawn again, or the creator's own), before approving it. */
export async function setReviewThumb(owner, runId, thumbUrl) {
  const job = await ownedJob(owner, runId)
  if (job.status !== 'awaiting') throw notAwaiting(job)
  if (!okThumb(thumbUrl)) throw Object.assign(new Error('That thumbnail can’t be used.'), { status: 400 })
  job.thumbUrl = String(thumbUrl)
  await saveJob(job)
  return publicJob(job)
}

/** Start working on a job without waiting for it (its own request, so it has a whole function's time). */
export async function kickUpload(job) {
  if (!job?.origin || !job.key) return
  try {
    await fetch(`${job.origin}/api/youtube/auto-work?id=${encodeURIComponent(job.runId)}&k=${encodeURIComponent(job.key)}`, { method: 'POST', signal: AbortSignal.timeout(1500) })
  } catch (_) {} // the abort is expected
}

/** What the app shows for a video. */
export function publicJob(job) {
  if (!job) return null
  return {
    status: job.status,
    mode: job.mode,
    error: job.error || '',
    needsReconnect: !!job.needsReconnect,
    retryAt: job.status === 'waiting' && job.tries ? job.nextAt : 0,
    url: job.youtube?.url || '',
    studioUrl: job.youtube?.studio || '',
    privacy: job.youtube?.privacy || '',
    publishAt: job.youtube?.publishAt || job.publishAt || '',
    thumbnail: job.thumb || '',
    thumbnailNote: job.thumbNote || '',
    // Approve before posting
    deadline: job.deadline || 0,
    ifLate: job.ifLate || '',
    title: job.title || '',
    thumbUrl: job.thumbUrl || '',
    late: job.late || '',
    at: job.updated || job.created || 0,
  }
}

/** The creator pressed Retry on a failed upload. */
export async function retryJob(owner, runId) {
  const job = await loadJob(runId)
  if (!job || job.owner !== owner) throw Object.assign(new Error('No upload for that video.'), { status: 404 })
  if (job.status !== 'failed') return publicJob(job)
  Object.assign(job, { status: 'waiting', tries: 0, nextAt: Date.now(), error: '', needsReconnect: false })
  await saveJob(job)
  await trackActive(job.runId)
  await kickUpload(job)
  return publicJob(job)
}

/**
 * Upload a finished video by hand from the app (the creator pressed "Upload to YouTube" on a video whose channel
 * isn't on automatic, or on one made before it was). Uses the channel's settings, or the given account.
 */
export async function queueManualUpload(owner, run, { account, mode = 'review', reviewPrivacy = 'private' } = {}) {
  if (run.status !== 'done' || !run.videoUrl) throw Object.assign(new Error('The video is not finished yet.'), { status: 409 })
  const had = await loadJob(run.id)
  if (had && had.status !== 'failed') return publicJob(had)
  const job = {
    runId: run.id, owner, channel: run.settings?.channel || '', account: String(account || ''), mode: AUTO_MODES.includes(mode) ? mode : 'review',
    reviewPrivacy: reviewPrivacy === 'unlisted' ? 'unlisted' : 'private',
    status: 'waiting', tries: 0, nextAt: Date.now(), error: '', origin: run.origin || '', key: randomBytes(18).toString('base64url'), created: Date.now(),
  }
  await saveJob(job)
  await trackActive(run.id)
  await kickUpload(job)
  return publicJob(job)
}

// ---------------------------------------------------------------- doing the upload

/** Railway's automatic-upload routes: the gate secret only, no user sign-in (see the Railway route notes). */
async function railway(path, body, timeoutMs) {
  let res
  try {
    res = await fetch(`${UPSTREAM}/api/files/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...gateSecretHeader() },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (_) {
    throw Object.assign(new Error('TubeOps file service is busy.'), { status: 503 })
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw Object.assign(new Error(data?.error || 'TubeOps file service is busy.'), { status: res.ok ? 502 : res.status })
  return data
}

function youtubeError(status, data, fallback) {
  const reason = data?.error?.errors?.[0]?.reason || data?.error?.status || ''
  const err = new Error(String(data?.error?.message || data?.error_description || fallback).replace(/<[^>]*>/g, '').slice(0, 240))
  err.status = status
  err.reason = reason
  return err
}

/** Tell YouTube a video is coming: its one-time upload address. */
export async function startUpload({ accessToken, size, title, description, tags, privacy, publishAt = '', fetchImpl = fetch }) {
  const res = await fetchImpl('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify(uploadBody({ title, description, tags, privacy, publishAt })),
  })
  if (!res.ok) throw youtubeError(res.status, await res.json().catch(() => ({})), 'Could not start the YouTube upload')
  const location = res.headers.get('location')
  if (!location) throw Object.assign(new Error('YouTube did not give an upload address.'), { status: 502 })
  return location
}

/** The video's details as YouTube takes them. A publish time needs the video private until then. */
export function uploadBody({ title, description, tags, privacy, publishAt = '' }) {
  return {
    snippet: { title, description, tags, categoryId: '22' },
    status: {
      privacyStatus: publishAt ? 'private' : privacy,
      ...(publishAt ? { publishAt } : {}),
      selfDeclaredMadeForKids: false,
      // TubeOps videos are AI-made: YouTube asks creators to say so.
      containsSyntheticMedia: true,
    },
  }
}

async function startThumbnail(accessToken, videoId, fetchImpl = fetch) {
  const res = await fetchImpl(`https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=resumable`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + accessToken },
  })
  if (!res.ok) throw youtubeError(res.status, await res.json().catch(() => ({})), 'YouTube would not take a thumbnail')
  const location = res.headers.get('location')
  if (!location) throw Object.assign(new Error('YouTube did not give a thumbnail address.'), { status: 502 })
  return location
}

/** The next midnight Pacific, when YouTube's daily limits start again, plus a few minutes. */
export function afterQuotaReset(now = Date.now()) {
  const tz = 'America/Los_Angeles'
  const day = calendarDay(now, tz)
  const next = calendarDay(Date.UTC(day.y, day.m - 1, day.d + 1, 12), tz)
  return zonedTime(next.y, next.m, next.d, 0, 10, tz)
}

/** What a failure means: try again (when), or stop and tell the creator why. */
export function failurePlan(err, tries, now = Date.now()) {
  const reason = String(err?.reason || '')
  if (err?.code === 'reconnect' || err?.status === 401 || reason === 'authError' || reason === 'youtubeSignupRequired') {
    return { retry: false, needsReconnect: true, message: 'The YouTube connection expired. Connect the channel again, then press Retry.' }
  }
  if (reason === 'quotaExceeded' || reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded') {
    return { retry: true, at: afterQuotaReset(now), message: "YouTube's daily upload allowance for TubeOps is used up. It tries again after midnight Pacific time." }
  }
  if (reason === 'uploadLimitExceeded') {
    return { retry: true, at: afterQuotaReset(now), message: 'This YouTube channel has reached its daily upload limit. It tries again tomorrow.' }
  }
  const temporary = !err?.status || err.status >= 500 || err.status === 429 || err.status === 408
  if (temporary && tries < MAX_TRIES) {
    return { retry: true, at: now + RETRY_WAITS_MIN[Math.min(tries, RETRY_WAITS_MIN.length) - 1 || 0] * 60000, message: 'YouTube or TubeOps had a bad moment. Trying again shortly.' }
  }
  return { retry: false, message: String(err?.message || 'The upload failed.').slice(0, 240) }
}

/** Is there more to do on this job now (or soon)? */
const openJob = (job) => job && (job.status === 'awaiting' || job.status === 'waiting' || job.status === 'uploading' || job.thumb === 'pending')

/**
 * Ask YouTube how far an upload got (a resumable session answers 200/201 with the video once it is all there,
 * 308 while it isn't). Resolves { done, video } or { done: false, gone } when the session ended.
 */
export async function uploadSessionState(uploadUrl, size, fetchImpl = fetch) {
  const res = await fetchImpl(uploadUrl, { method: 'PUT', headers: { 'Content-Length': '0', 'Content-Range': `bytes */${size}` } })
  if (res.status === 200 || res.status === 201) return { done: true, video: await res.json().catch(() => ({})) }
  if (res.status === 308) return { done: false }
  if (res.status === 404 || res.status === 410) return { done: false, gone: true }
  throw youtubeError(res.status, await res.json().catch(() => ({})), 'YouTube could not say how the upload went')
}

/**
 * Do the next step of a job. Called from its own request (POST /api/youtube/auto-work?id&k), so each step has a
 * whole function's time; a step that leaves more to do starts the next one. Steps: write the description →
 * upload → (if the upload's answer was lost) ask YouTube how it went → the thumbnail.
 * `deps` lets tests replace the network. Never throws: the outcome is saved on the job.
 */
export async function processUpload(id, key, deps = {}) {
  const d = {
    loadRun: (rid) => kvGetJson('vrun:' + rid),
    falKey: String(process.env.FAL_KEY || process.env.FAL_API_KEY || '').replace(/^Key\s+/i, '').trim(),
    files: railway,
    fetchImpl: fetch,
    nicheOf: async () => '',
    now: () => Date.now(),
    lock: (k) => kvLock(k, LOCK_SECONDS),
    unlock: (k) => kvDel(k),
    describe: describeRun,
    refresh: ensureAccessToken,
    kick: kickUpload,
    ...deps,
  }
  let job = await loadJob(id)
  if (!job || !key || key !== job.key) return { status: 404, body: { error: 'No such upload' } }
  if (!openJob(job)) return { status: 200, body: publicJob(job) }
  if (job.status === 'waiting' && job.nextAt > d.now()) return { status: 200, body: publicJob(job) }
  if (job.status === 'awaiting' && (job.deadline || 0) > d.now()) return { status: 200, body: publicJob(job) }
  if (!(await d.lock(lockKey(id)))) return { status: 202, body: { busy: true } }
  let again = false
  try {
    job = (await loadJob(id)) || job
    if (!openJob(job)) return { status: 200, body: publicJob(job) }
    // An upload in progress, still within its time: leave it alone.
    if (job.status === 'uploading' && d.now() - (job.updated || 0) < UPLOADING_STALE_MS) return { status: 202, body: { busy: true } }
    const run = await d.loadRun(job.runId)
    try {
      if (job.status === 'awaiting') {
        // Nobody approved it by its deadline.
        if (job.ifLate === 'skip') Object.assign(job, { status: 'skipped', late: 'skipped', skippedBy: 'deadline' })
        else {
          Object.assign(job, { status: 'waiting', nextAt: d.now(), late: 'posted' })
          // Its slot has passed: it goes public at once, without taking the next day's slot.
          if (job.mode === 'schedule') job.publishAt = new Date(job.deadline || d.now()).toISOString()
          again = true
        }
      } else if (!run || run.status !== 'done' || !run.videoUrl) {
        job.status = 'failed'
        job.error = 'This video is no longer kept, so it can’t be uploaded.'
      } else if (job.status === 'waiting' && !job.publish) {
        await describeStep(job, run, d)
        again = true
      } else if (job.status === 'waiting') {
        job.tries = (job.tries || 0) + 1
        again = await uploadStep(job, run, d)
      } else if (job.status === 'uploading') {
        again = await checkStep(job, run, d)
      } else if (job.thumb === 'pending') {
        await thumbStep(job, run, d)
      }
    } catch (e) {
      const plan = failurePlan(e, job.tries || 1, d.now())
      job.error = plan.message
      job.needsReconnect = !!plan.needsReconnect
      if (plan.retry && (job.tries || 0) < MAX_TRIES + 5) { job.status = 'waiting'; job.nextAt = plan.at } else job.status = 'failed'
      if (plan.needsReconnect) {
        const acct = await loadAccount(job.owner, job.account).catch(() => null)
        if (acct) { acct.needs_reconnect = true; await saveAccount(job.owner, acct).catch(() => {}) }
      }
    }
    await saveJob(job)
    if (!openJob(job)) await trackActive(id, false)
    return { status: 200, body: publicJob(job) }
  } finally {
    await d.unlock(lockKey(id))
    if (again) await d.kick(job)
  }
}

async function accessFor(job, d) {
  const account = await loadAccount(job.owner, job.account)
  if (!account || account.needs_reconnect) throw Object.assign(new Error('Reconnect'), { code: 'reconnect', status: 401 })
  const fresh = await d.refresh(account)
  await saveAccount(job.owner, fresh).catch(() => {})
  return fresh.access_token
}

/** Description, tags and chapters: once per job, kept for retries. A failed write-up still uploads. */
async function describeStep(job, run, d) {
  let publish = {}
  try { publish = await d.describe(run, { falKey: d.falKey, niche: await d.nicheOf(job), chapters: !isShort(run) }) } catch (_) {}
  job.publish = { description: publish.description || '', tags: publish.tags || [] }
}

function settingsOf(job, all) {
  return normalizeAutoSettings({ ...(all[job.channel] || {}), mode: job.mode, ...(job.reviewPrivacy ? { reviewPrivacy: job.reviewPrivacy } : {}) })
}

/** Send the video. Returns true when another step should follow (the thumbnail, or checking a lost answer). */
async function uploadStep(job, run, d) {
  const token = await accessFor(job, d)
  const settings = settingsOf(job, await loadAutoSettings(job.owner))
  // The publish time is picked once, so a retry keeps the same day.
  if (job.mode === 'schedule' && !job.publishAt) job.publishAt = await takeSlot(job.owner, job.channel, settings, d.now())
  // A slot that passed while retrying: publish straight away (YouTube refuses a time in the past).
  const publishAt = job.publishAt && Date.parse(job.publishAt) > d.now() + 5 * 60000 ? job.publishAt : ''
  const plan = uploadPlan(settings, publishAt)
  if (job.mode === 'schedule' && !publishAt) plan.privacy = 'public'
  job.plan = plan
  const { size } = await d.files('auto-size', { url: run.videoUrl }, 30000)
  const uploadUrl = await startUpload({ accessToken: token, size, ...youtubeText(run, { ...job.publish, title: job.title || '' }), ...plan, fetchImpl: d.fetchImpl })
  job.status = 'uploading'
  job.session = { url: uploadUrl, size }
  await saveJob(job)
  let out
  try {
    out = await d.files('auto-youtube', { url: run.videoUrl, upload_url: uploadUrl, size }, 240000)
  } catch (e) {
    // No answer (it took too long, or the line dropped): the video may still be going up. Ask YouTube later.
    if (!e?.status || e.status >= 500) { job.updated = d.now(); return false }
    throw e
  }
  if (!out.ok) {
    job.status = 'waiting'
    job.session = null
    throw youtubeError(out.status || 502, out.data || {}, 'YouTube did not take the video')
  }
  return finished(job, run, out.data || {}, settings, d)
}

/** The upload's answer was lost: ask YouTube whether the video arrived. */
async function checkStep(job, run, d) {
  const s = job.session
  if (!s?.url) { job.status = 'waiting'; job.nextAt = d.now(); return true }
  const st = await uploadSessionState(s.url, s.size, d.fetchImpl)
  if (st.done) return finished(job, run, st.video || {}, settingsOf(job, await loadAutoSettings(job.owner)), d)
  // It didn't all arrive: start again with a new upload (this counted as a try).
  job.status = 'waiting'
  job.session = null
  job.nextAt = d.now()
  if ((job.tries || 0) >= MAX_TRIES) { job.status = 'failed'; job.error = 'The upload kept stopping part-way. Press Retry to try again.'; return false }
  return true
}

function finished(job, run, video, settings, d) {
  const vid = String(video.id || '')
  const plan = job.plan || {}
  job.youtube = {
    id: vid,
    url: vid ? (isShort(run) ? 'https://www.youtube.com/shorts/' + vid : 'https://www.youtube.com/watch?v=' + vid) : '',
    studio: vid ? 'https://studio.youtube.com/video/' + vid + '/edit' : '',
    privacy: video.status?.privacyStatus || plan.privacy || '',
    publishAt: plan.publishAt || '',
    at: d.now(),
  }
  job.status = plan.publishAt ? 'scheduled' : 'uploaded'
  job.session = null
  job.error = ''
  job.needsReconnect = false
  // Shorts don't show custom thumbnails.
  if (isShort(run) || !vid || !settings.thumbnail) { job.thumb = 'none'; return false }
  if (!job.thumbUrl && !run.thumbUrl) { job.thumb = 'none'; job.thumbNote = 'No thumbnail was made, so YouTube picked a frame.'; return false }
  job.thumb = 'pending'
  return true
}

/** The thumbnail. A failure here never undoes the upload. */
async function thumbStep(job, run, d) {
  try {
    const token = await accessFor(job, d)
    const at = await startThumbnail(token, job.youtube.id, d.fetchImpl)
    const t = await d.files('auto-thumbnail', { url: job.thumbUrl || run.thumbUrl, upload_url: at }, 90000)
    if (!t.ok) throw youtubeError(t.status || 502, t.data || {}, 'YouTube did not take the thumbnail')
    job.thumb = 'set'
    job.thumbNote = ''
  } catch (e) {
    job.thumb = 'failed'
    job.thumbNote = e?.status === 403
      ? 'YouTube only allows custom thumbnails on verified channels. Verify the channel at youtube.com/verify, then add it in YouTube Studio.'
      : 'The thumbnail could not be set. Add it in YouTube Studio.'
  }
}

/** The every-minute job (lib/runs-api.js sweepRuns): start the uploads that are due. */
export async function sweepUploads(now = Date.now()) {
  const active = (await kvGetJson(ACTIVE_KEY)) || {}
  const ids = Object.keys(active).slice(0, 50)
  let started = 0
  const keep = { ...active }
  await Promise.all(ids.map(async (id) => {
    const job = await loadJob(id)
    if (!openJob(job)) { delete keep[id]; return }
    const due = job.status === 'awaiting' ? (job.deadline || 0) <= now : job.status === 'waiting' ? job.nextAt <= now : job.status === 'uploading' ? now - (job.updated || 0) > UPLOADING_STALE_MS : now - (job.updated || 0) > 60000
    if (due) { started++; await kickUpload(job) }
  }))
  if (Object.keys(keep).length !== Object.keys(active).length) await kvSetJsonTtl(ACTIVE_KEY, keep, JOB_TTL)
  return { uploads: Object.keys(keep).length, uploadsStarted: started }
}

/** Upload states for several of the owner's videos, for the app's channel page. */
export async function jobsFor(owner, runIds) {
  const out = {}
  await Promise.all((runIds || []).slice(0, 60).map(async (id) => {
    const job = await loadJob(id)
    if (job && job.owner === owner) out[id] = publicJob(job)
  }))
  return out
}

export const _test = { tzOffsetMin, calendarDay, RETRY_WAITS_MIN }
