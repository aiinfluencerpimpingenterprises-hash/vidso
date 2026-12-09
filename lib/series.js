/**
 * Daily series: a channel makes a new episode every day, in its own style, and posts it to YouTube at a set time,
 * with nobody signed in.
 *
 * How a day goes:
 *   - LEAD_MIN before the post time, the every-minute job (sweepSeries, from the runs cron) starts that day's
 *     episode as a normal server video (lib/runs-api.js startRunFor), on the channel's current style, narrator and
 *     length (its server copy, lib/channel-store.js), with the next topic from the series' list, or else the first of
 *     today's ideas for the channel's niche it hasn't used.
 *   - The run works with a series pass (lib/series-pass.js) instead of a sign-in, renewed as it goes.
 *   - When it is done, the channel's automatic YouTube upload (lib/youtube-auto.js, schedule mode, set to the series'
 *     time) puts it up private with that day's publish time, and YouTube makes it public then.
 *   - A day that can't be made (no plan, too few credits, no topic) is skipped and said so. Three skipped days in a
 *     row pause the series, so nobody comes back to weeks of failures.
 *
 * Records (shared KV):
 *   series:<owner>   { [tubeopsChannelId]: series }
 *   series-due       { "<owner>|<channel>": when the job should next look at it }
 */
import { kvDel, kvGetJson, kvLock, kvSetJsonTtl } from './kv.js'
import { DEFAULT_TIME, DEFAULT_TZ, calendarDay, zonedTime } from './youtube-auto.js'
import { mintSeriesPass, seriesPassConfigured } from './series-pass.js'
import { MUSIC } from './video-options.js'
import { MUSIC_LIBRARY, musicUrl } from './music-library.js'

const YEAR = 400 * 24 * 3600
const DUE_KEY = 'series-due'
const seriesKey = (owner) => 'series:' + owner
const lockKey = (id) => 'series-lock:' + id
const LOCK_SECONDS = 240

export const LEAD_MIN = 180 // the episode starts being made this long before it posts
export const LAST_CALL_MIN = 50 // closer than this to the post time, there's no time left to make that day's episode
export const RETRY_MIN = 10 // a passing problem (TubeOps or YouTube busy): look again this much later
export const BUSY_RETRY_MIN = 5 // the channel is still making another video
export const STOP_AFTER = [0, 7, 14, 30] // 0: keep going
export const MAX_TOPICS = 60
export const MAX_SKIPS = 3
const HISTORY = 30
const PER_SWEEP = 20

const validTz = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: String(tz) }); return !!tz } catch (_) { return false } }
const dayKey = ({ y, m, d }) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const clean = (t, n = 200) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const sameTopic = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase()

/** One channel's series, always complete and safe. Off unless turned on. */
export function normalizeSeries(s = {}) {
  const topics = (Array.isArray(s?.topics) ? s.topics : String(s?.topics || '').split('\n')).map((t) => clean(t)).filter((t) => t.length >= 3)
  return {
    on: s?.on === true,
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s?.time || '')) ? String(s.time) : DEFAULT_TIME,
    tz: validTz(s?.tz) ? String(s.tz) : DEFAULT_TZ,
    topics: topics.slice(0, MAX_TOPICS),
    autoTopics: s?.autoTopics !== false,
    stopAfter: STOP_AFTER.includes(Number(s?.stopAfter)) ? Number(s.stopAfter) : 0,
    // Background music: the tracks to pick from (lib/music-library.js; an older single pick from MUSIC still
    // works). Each episode gets one of them at random. None: no music.
    music: (Array.isArray(s?.music) ? s.music : s?.music ? [s.music] : []).map(String).filter((id, i, all) => all.indexOf(id) === i && (MUSIC_LIBRARY.some((t) => t.id === id) || MUSIC.some((m) => m.id === id))).slice(0, 60),
    lastMusic: String(s?.lastMusic || ''),
    musicVolume: Math.min(0.6, Math.max(0.05, Number(s?.musicVolume) || 0.2)),
    made: Math.max(0, Number(s?.made) || 0),
    skipped: Math.max(0, Number(s?.skipped) || 0), // days skipped in a row
    lastDay: /^\d{4}-\d{2}-\d{2}$/.test(String(s?.lastDay || '')) ? String(s.lastDay) : '',
    history: Array.isArray(s?.history) ? s.history.slice(0, HISTORY) : [],
    error: clean(s?.error, 300),
    // Whose videos these are: the pass is made out to them. Set by the server, never by the page.
    uid: String(s?.uid || ''),
    email: String(s?.email || ''),
    created: Number(s?.created) || 0,
    updated: Number(s?.updated) || 0,
  }
}

/**
 * The next episode to make: the first day after the last one made (or skipped) whose post time is still far enough
 * off to make it. { day: 'YYYY-MM-DD', postAt, makeAt } (ms).
 */
export function nextEpisode(series, now = Date.now()) {
  const s = normalizeSeries(series)
  const [hh, mm] = s.time.split(':').map(Number)
  const start = calendarDay(now, s.tz)
  for (let i = 0; i < 400; i++) {
    const day = calendarDay(Date.UTC(start.y, start.m - 1, start.d + i, 12), s.tz)
    const key = dayKey(day)
    if (s.lastDay && key <= s.lastDay) continue
    const postAt = zonedTime(day.y, day.m, day.d, hh, mm, s.tz)
    if (postAt - LAST_CALL_MIN * 60000 <= now) continue
    return { day: key, postAt, makeAt: postAt - LEAD_MIN * 60000 }
  }
  return null
}

/** What the app shows. Never the account id or email. */
export function publicSeries(series, now = Date.now()) {
  const s = normalizeSeries(series)
  const next = s.on ? nextEpisode(s, now) : null
  return {
    on: s.on,
    time: s.time,
    tz: s.tz,
    topics: s.topics,
    autoTopics: s.autoTopics,
    stopAfter: s.stopAfter,
    music: s.music,
    musicVolume: s.musicVolume,
    made: s.made,
    error: s.error,
    next: next ? { day: next.day, postAt: new Date(next.postAt).toISOString(), makeAt: new Date(next.makeAt).toISOString(), topic: s.topics[0] || '' } : null,
    history: s.history.map((h) => ({ day: h.day, topic: h.topic || '', runId: h.runId || '', status: h.status, note: h.note || '', at: h.at || 0 })),
  }
}

// ---------------------------------------------------------------- storage

export async function loadAllSeries(owner) {
  const all = (await kvGetJson(seriesKey(owner))) || {}
  return Object.fromEntries(Object.entries(all).map(([k, v]) => [k, normalizeSeries(v)]))
}

async function saveAll(owner, all) {
  if (!(await kvSetJsonTtl(seriesKey(owner), all, YEAR))) throw Object.assign(new Error('Could not save. Try again.'), { status: 503 })
}

async function setDue(id, at) {
  const due = (await kvGetJson(DUE_KEY)) || {}
  if (at) due[id] = at
  else delete due[id]
  await kvSetJsonTtl(DUE_KEY, due, YEAR)
}

const dueId = (owner, channel) => owner + '|' + channel

/**
 * Save what the creator chose for one channel's series. `who` is the signed-in account ({ owner, uid, email }):
 * the pass is made out to it. Turning it on (again) clears the skip count and the last error.
 */
export async function saveSeries(who, channelId, want, now = Date.now()) {
  const channel = String(channelId || '').slice(0, 80)
  if (!channel) throw Object.assign(new Error('Say which channel.'), { status: 400 })
  if (!who?.owner || !who?.uid) throw Object.assign(new Error('Your account has no id.'), { status: 400 })
  const all = await loadAllSeries(who.owner)
  const had = all[channel] || normalizeSeries({})
  const next = normalizeSeries({
    ...had,
    on: want?.on === true,
    time: want?.time ?? had.time,
    tz: want?.tz ?? had.tz,
    topics: want?.topics ?? had.topics,
    autoTopics: want?.autoTopics ?? had.autoTopics,
    stopAfter: want?.stopAfter ?? had.stopAfter,
    music: want?.music ?? had.music,
    musicVolume: want?.musicVolume ?? had.musicVolume,
    uid: who.uid,
    email: who.email || '',
    created: had.created || now,
    updated: now,
  })
  if (next.on && !had.on) { next.skipped = 0; next.error = ''; if (next.stopAfter && next.made >= next.stopAfter) next.made = 0 }
  all[channel] = next
  await saveAll(who.owner, all)
  const ep = next.on ? nextEpisode(next, now) : null
  await setDue(dueId(who.owner, channel), ep ? ep.makeAt : 0)
  return next
}

// ---------------------------------------------------------------- the daily job

function skip(s, ep, note, now) {
  s.history = [{ day: ep.day, status: 'skipped', note, at: now }, ...s.history].slice(0, HISTORY)
  s.lastDay = ep.day
  s.skipped += 1
  s.error = note
  if (s.skipped >= MAX_SKIPS) {
    s.on = false
    s.error = `${note} The series is paused after ${MAX_SKIPS} missed days in a row. Turn it on again when it’s fixed.`
  }
}

/** The topic for today: the series' own list first, then today's ideas for the channel's niche it hasn't used. */
async function topicFor(s, channel, d, genre = '') {
  if (s.topics.length) return { topic: s.topics[0], fromList: true }
  if (!s.autoTopics) return { topic: '' }
  const used = [...s.history.map((h) => h.topic), ...(channel.videos || []).map((v) => v.topic)].filter(Boolean)
  if (!channel.niche && !channel.about && !genre) return { topic: '', note: 'This channel has no niche or description to pick topics from. Add topics to the series.' }
  let out
  // The niche's breakout videos when TubeOps follows that niche; otherwise ideas from the channel's genre and
  // description (d.ideas decides).
  try { out = await d.ideas({ niche: channel.niche, about: channel.about, channel: channel.name, genre, avoid: used.slice(0, 20) }) } catch (_) { out = null }
  if (!out || out.status >= 400) return { topic: '', retry: true, note: 'Today’s topic ideas aren’t available right now.' }
  for (const idea of out.body?.ideas || []) {
    const t = clean(typeof idea === 'string' ? idea : idea?.topic)
    if (t.length >= 3 && !used.some((u) => sameTopic(u, t))) return { topic: t }
  }
  return { topic: '', note: 'Today’s ideas were all used already. Add topics to the series.' }
}

/**
 * Look at one channel's series: start today's episode if it is time, skip the day if it can't be made, or say when
 * to look next. `d` carries everything that leaves this file, so tests can stand in for it.
 *
 * `opts.now` (Make now in the app): start an episode straight away, outside the daily schedule. Nothing that stops
 * it counts as a missed day; it just says why ({ failed, note }). `opts.topic` picks its topic, `opts.post` how it
 * goes to YouTube: 'private' (default), 'public' or 'none'. The daily episodes carry on as planned.
 */
export async function makeEpisode(owner, channelId, now, d, opts = {}) {
  const NOW = opts.now === true
  const id = dueId(owner, channelId)
  const all = await loadAllSeries(owner)
  const s = all[channelId]
  const fail = (note) => ({ channel: channelId, failed: true, note })
  if (NOW && !s) return fail('This channel has no series yet.')
  if (NOW && s.stopAfter && s.made >= s.stopAfter) return fail('This series has made all its episodes. Pick more on the Schedule step.')
  if (!NOW && !s?.on) { await setDue(id, 0); return { channel: channelId, off: true } }
  if (!NOW && s.stopAfter && s.made >= s.stopAfter) {
    s.on = false
    s.error = ''
    s.updated = now
    await saveAll(owner, all)
    await setDue(id, 0)
    return { channel: channelId, finished: true }
  }
  const ep = NOW ? { day: dayKey(calendarDay(now, s.tz)), postAt: now, makeAt: now } : nextEpisode(s, now)
  if (!ep) { await setDue(id, 0); return { channel: channelId, off: true } }
  if (now < ep.makeAt) { await setDue(id, ep.makeAt); return { channel: channelId, waiting: true } }

  const later = async (minutes, note) => {
    if (NOW) return fail(note || 'TubeOps is busy. Try again in a minute.')
    if (note) { s.error = note; s.updated = now; await saveAll(owner, all) }
    await setDue(id, now + minutes * 60000)
    return { channel: channelId, retry: true, note }
  }
  const skipped = async (note) => {
    if (NOW) return fail(note.replace(/,? so today’s episode wasn’t made\.$/, '.').replace('today’s episode', 'this episode'))
    skip(s, ep, note, now)
    s.updated = now
    await saveAll(owner, all)
    const nxt = s.on ? nextEpisode(s, now) : null
    await setDue(id, nxt ? nxt.makeAt : 0)
    return { channel: channelId, skipped: true, note }
  }

  // Who: the account the series belongs to, signed in with its pass.
  let pass
  let user
  try {
    pass = mintSeriesPass({ sub: s.uid, email: s.email }, { now })
    ;({ user } = await d.requireUser(pass))
  } catch (e) {
    if (e?.code === 'series_off') return later(60, 'Daily series are switched off on TubeOps right now.')
    if (e?.status === 401 || e?.status === 403) return skipped('TubeOps couldn’t sign in to your account for this episode.')
    return later(RETRY_MIN, 'TubeOps was busy. It will try again shortly.')
  }
  if (d.ownerOf(user) !== owner) return skipped('This series belongs to another account.')

  // Plan, channel, credits.
  let acct
  try { acct = await d.accountView(user) } catch (_) { return later(RETRY_MIN, 'TubeOps was busy. It will try again shortly.') }
  if (!acct?.plan_active) return skipped('Your TubeOps plan isn’t active, so today’s episode wasn’t made.')
  const stored = (await d.loadChannels(owner)).find((c) => c.id === channelId)
  if (!stored) {
    s.on = false
    s.error = 'This channel was deleted, so its series stopped.'
    s.updated = now
    await saveAll(owner, all)
    await setDue(id, 0)
    return { channel: channelId, off: true, note: s.error }
  }
  let channel
  try { channel = d.channelOf(stored) } catch (e) { return skipped('This channel’s settings can’t be used for automatic episodes: ' + clean(e?.message, 160)) }
  if (!channel.voiceId) return skipped('Pick a narrator for this channel so episodes can be made.')
  // An episode that can't post would be paid for and go nowhere.
  let uploads = 'ok'
  if (!(NOW && opts.post === 'none')) {
    try { uploads = await d.uploadsReady(owner, channelId) } catch (_) { return later(RETRY_MIN, 'TubeOps was busy. It will try again shortly.') }
  }
  if (uploads === 'off') return skipped('Automatic YouTube uploads are off for this channel, so today’s episode wasn’t made.')
  if (uploads === 'reconnect') return skipped('This channel’s YouTube connection needs connecting again, so today’s episode wasn’t made.')
  const est = d.estimate(channel, user)
  if (est.tooLong) return skipped('This channel’s video length is longer than your plan allows.')
  if ((Number(acct.credits_left) || 0) < est.credits) return skipped(`Not enough credits for today’s episode: it needs about ${est.credits} and ${Number(acct.credits_left) || 0} are left.`)

  // What it's about.
  const own = NOW ? clean(opts.topic) : ''
  const pick = own.length >= 3 ? { topic: own } : await topicFor(s, channel, d, String(stored.genre || ''))
  if (!pick.topic) {
    if (pick.retry && now < ep.postAt - LAST_CALL_MIN * 60000 - RETRY_MIN * 60000) return later(RETRY_MIN, pick.note)
    return skipped(pick.note || 'There’s no topic for today. Add topics to the series.')
  }

  // Make it.
  let out
  let pickId = ''
  try {
    const settings = { ...d.runSettings(channel, { topic: pick.topic }), review: [] }
    // One of the series' tracks at random, not the same as last time when there's a choice.
    const pool = s.music.length > 1 ? s.music.filter((id) => id !== s.lastMusic) : s.music
    pickId = pool[Math.floor((d.random ? d.random() : Math.random()) * pool.length)] || ''
    const lib = MUSIC_LIBRARY.find((t) => t.id === pickId)
    const old = !lib && MUSIC.find((m) => m.id === pickId)
    if (lib || old) settings.music = { url: lib ? musicUrl(lib) : old.url, volume: s.musicVolume }
    const post = ['public', 'none'].includes(opts.post) ? opts.post : 'private'
    out = await d.startRun({ user, token: pass, settings, series: { channel: channelId, day: ep.day, sub: s.uid, email: s.email, ...(NOW ? { now: true, post } : {}) } })
  } catch (_) {
    return later(RETRY_MIN, 'TubeOps was busy. It will try again shortly.')
  }
  if (out?.status === 409) return later(BUSY_RETRY_MIN, NOW ? 'This channel is still making another video. Try again when it’s done.' : '')
  if (!out || out.status >= 400) {
    if (!out || out.status >= 500) return later(RETRY_MIN, 'TubeOps was busy. It will try again shortly.')
    return skipped(clean(out.body?.error || 'Today’s episode couldn’t be started.', 200))
  }
  const runId = String(out.body?.run?.id || '')
  if (pick.fromList) s.topics = s.topics.slice(1)
  if (pickId) s.lastMusic = pickId
  if (NOW) {
    // An extra episode: the daily ones keep their days and times.
    s.history = [{ day: ep.day, topic: pick.topic, runId, status: 'started', at: now, now: true }, ...s.history].slice(0, HISTORY)
    s.made += 1
    s.updated = now
    await saveAll(owner, all)
    return { channel: channelId, started: runId, topic: pick.topic }
  }
  s.history = [{ day: ep.day, topic: pick.topic, runId, status: 'started', at: now }, ...s.history].slice(0, HISTORY)
  s.lastDay = ep.day
  s.made += 1
  s.skipped = 0
  s.error = ''
  s.updated = now
  await saveAll(owner, all)
  const nxt = s.stopAfter && s.made >= s.stopAfter ? null : nextEpisode(s, now)
  await setDue(id, nxt ? nxt.makeAt : now + 60000) // finished: one more look turns it off
  return { channel: channelId, started: runId, topic: pick.topic }
}

/**
 * The YouTube box changed a channel's daily upload time: its series follows, so each episode is made for the slot it
 * will post in.
 */
export async function followUploadTime(owner, channelId, upload, now = Date.now()) {
  if (upload?.mode !== 'schedule') return null
  const all = await loadAllSeries(owner)
  const s = all[channelId]
  if (!s || (s.time === upload.time && s.tz === upload.tz)) return null
  s.time = normalizeSeries({ time: upload.time }).time
  s.tz = normalizeSeries({ tz: upload.tz }).tz
  s.updated = now
  await saveAll(owner, all)
  const ep = s.on ? nextEpisode(s, now) : null
  await setDue(dueId(owner, channelId), ep ? ep.makeAt : 0)
  return s
}

/** Make now: one episode straight away, never at the same moment as the daily job's look at this series. */
export async function makeEpisodeNow(owner, channelId, d, opts = {}, now = Date.now()) {
  if (!seriesPassConfigured()) return { channel: channelId, failed: true, note: 'Daily series aren’t switched on for TubeOps yet.' }
  const id = dueId(owner, channelId)
  if (!(await kvLock(lockKey(id), LOCK_SECONDS))) return { channel: channelId, failed: true, note: 'An episode of this series is starting right now. Try again in a minute.' }
  try {
    return await makeEpisode(owner, channelId, now, d, { ...opts, now: true })
  } finally {
    await kvDel(lockKey(id))
  }
}

/** The every-minute job: look at the series whose time has come. */
export async function sweepSeries(d, now = Date.now()) {
  if (!seriesPassConfigured()) return { series: 0, seriesOff: true }
  const due = (await kvGetJson(DUE_KEY)) || {}
  const ready = Object.entries(due).filter(([, at]) => Number(at) <= now).sort((a, b) => a[1] - b[1]).slice(0, PER_SWEEP)
  const results = []
  const one = async ([id]) => {
    const cut = id.indexOf('|')
    const owner = id.slice(0, cut)
    const channel = id.slice(cut + 1)
    if (!owner || !channel) { await setDue(id, 0); return }
    // Two sweeps a minute apart must never both start the same day's episode.
    if (!(await kvLock(lockKey(id), LOCK_SECONDS))) return
    try {
      results.push(await makeEpisode(owner, channel, now, d))
    } catch (e) {
      await setDue(id, now + RETRY_MIN * 60000)
      results.push({ channel, error: clean(e?.message, 120) })
    } finally {
      await kvDel(lockKey(id))
    }
  }
  // One after another: the due list is one record, and two at once could each save over the other's change.
  for (const entry of ready) await one(entry)
  return { series: Object.keys(due).length, seriesLooked: results.length, seriesStarted: results.filter((r) => r.started).length }
}

export const _test = { DUE_KEY, seriesKey, dueId }
