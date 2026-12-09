/**
 * Server-side video runs (lib/video-run.js), so a video keeps being made after
 * the tab is closed. Served by the /api/youtube function (Vercel's function cap)
 * under /api/youtube/runs/…:
 *
 *   POST /api/youtube/runs/start           start a run  { settings }                  (Bearer)
 *   GET  /api/youtube/runs/latest          the signed-in user's newest run            (Bearer)
 *   GET  /api/youtube/runs/:id             one run's progress                         (Bearer, owner)
 *   GET  /api/youtube/runs/:id/edit        a finished run as an editor project        (Bearer, owner)
 *   POST /api/youtube/runs/:id/cancel      stop it                                    (Bearer, owner)
 *   POST /api/youtube/runs/:id/tick?k=…    do the next step (the run's own key; no user token)
 *
 * Each tick does one bounded step under a lock, saves the record, then calls
 * the next tick itself. Anyone watching (GET) also nudges a run that has gone
 * quiet, and a job every minute (sweepRuns, from vercel.json crons) does the
 * same for runs nobody is watching, so a dropped hand-off only costs a minute.
 *
 * A run works with the user's access token only, never their refresh token:
 * those work once, so using the browser's here signed the browser out. When the
 * access token is nearly out the run waits, and any signed-in look at it
 * (GET) brings a newer one and carries on.
 */
import { randomBytes } from 'node:crypto'
import { readJson, requireUser, send } from '../api/_lib/http.js'
import { kvConfigured, kvGetJson, kvSetJsonTtl, kvLock, kvDel } from './kv.js'
import { encryptRecord, decryptRecord } from './youtube.js'
import { gateHref } from './studio-gate.js'
import { jwtExpMs } from './session-store.js'
import { saveRenderOnRailway } from './railway-media.js'
import { gateSecretHeader } from './gate-run.js'
import { newRun, advanceRun, publicRun, editRecord, shiftRunClocks, continueHeld } from './video-run.js'
import { resolveAccess } from './enforce.js'
import { autoSettingsFor, enqueueAutoUpload, sweepUploads } from './youtube-auto.js'
import { mintSeriesPass, seriesPassConfigured } from './series-pass.js'

const UPSTREAM = process.env.UPSTREAM_API || 'https://vibrant-patience-production-a7f0.up.railway.app'
const TTL = 7 * 24 * 3600
const STEP_BUDGET_MS = 200000 // leaves room under maxDuration for saving and the hand-off
const AUTH_MARGIN_MS = STEP_BUDGET_MS + 100000 // a step may run this long, so its token must last longer
const STALE_MS = 75000 // a running record not touched for this long gets nudged by viewers

const ACTIVE_KEY = 'vrun-active' // { runId: startedAt } for every video being made, so the minute job can find them
const ACTIVE_MAX_MS = 6 * 3600 * 1000 // nothing takes this long: older entries are dropped
const runKey = (id) => 'vrun:' + id
const ownerKey = (owner) => 'vrun-latest:' + owner
const authKey = (id) => 'vrun-auth:' + id // newest access token; its own record so a look never overwrites a step's progress
const cancelKey = (id) => 'vrun-cancel:' + id // its own record: a step that is running would save over a cancelled run
const LOCK_SECONDS = 330 // longer than a function can run (300s), so two steps never overlap
const lockKey = (id) => 'vrun-lock:' + id
export const ownerOf = (user) => String(user?.id || user?.user_id || user?.email || '').trim()

function originOf(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim()
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim()
  return host ? `${proto}://${host}` : ''
}

async function load(id) {
  return id ? kvGetJson(runKey(id)) : null
}
async function save(run) {
  return kvSetJsonTtl(runKey(run.id), run, TTL)
}

/** Mark the run stopped if the user cancelled it while this step was working. */
async function noteCancelled(run) {
  if (run.status === 'cancelled' || !(await kvGetJson(cancelKey(run.id)))) return run.status === 'cancelled'
  // Finished anyway: keep the video.
  if (run.status === 'done') return false
  run.status = 'cancelled'
  run.stage = 'cancelled'
  run.updated = Date.now()
  return true
}
/** Save, and again if the store has a bad moment: what isn't saved would be bought again. */
async function saveSurely(run, waits = [500, 1500, 3000, 5000]) {
  for (const ms of [0, ...waits]) {
    if (ms) await new Promise((r) => setTimeout(r, ms))
    if (await save(run)) return true
  }
  return false
}

/** Remember a run as in progress. A lost update here only means the open page restarts it, as before. */
async function trackActive(id) {
  const map = (await kvGetJson(ACTIVE_KEY)) || {}
  map[id] = Date.now()
  await kvSetJsonTtl(ACTIVE_KEY, map, TTL)
}

/**
 * Which tracked runs to restart and which to forget. `runs` maps id → the stored run (or null).
 * Restart: still running and either paused by the host (nudge) or not touched for STALE_MS.
 * Forget: finished, failed, cancelled, missing, or tracked for longer than any video takes.
 */
export function sweepPlan(active, runs, now = Date.now()) {
  const restart = []
  const keep = {}
  for (const [id, at] of Object.entries(active || {})) {
    const run = runs[id]
    if (!run || run.status !== 'running' || now - (Number(at) || 0) > ACTIVE_MAX_MS) continue
    keep[id] = at
    if (run.hold) continue // waiting for the creator to check it: nothing to restart
    if (run.nudge || now - (run.updated || 0) > STALE_MS) restart.push(id)
  }
  return { restart, keep }
}

/** The every-minute job: restart videos that paused or went quiet, whether or not anyone has the page open. */
export async function sweepRuns() {
  if (!kvConfigured() || String(process.env.TUBEOPS_SERVER_RUNS || '') !== '1') return { ok: true, off: true }
  const active = (await kvGetJson(ACTIVE_KEY)) || {}
  const ids = Object.keys(active).slice(0, 100)
  const runs = {}
  await Promise.all(ids.map(async (id) => { runs[id] = await load(id) }))
  const { restart, keep } = sweepPlan(Object.fromEntries(ids.map((id) => [id, active[id]])), runs)
  await Promise.all(restart.map((id) => { runs[id]._fresh = true; return kick(runs[id]) }))
  if (Object.keys(keep).length !== Object.keys(active).length) await kvSetJsonTtl(ACTIVE_KEY, keep, TTL)
  // Automatic YouTube uploads that are due (lib/youtube-auto.js): retries, and ones whose answer was lost.
  let uploads = {}
  try { uploads = await sweepUploads() } catch (_) {}
  return { ok: true, tracked: Object.keys(keep).length, restarted: restart.length, ...uploads }
}

/** Start the next step without waiting for it to finish. */
async function kick(run) {
  if (!run?.origin || run.status !== 'running') return
  // The host cut this chain of steps (508): don't extend it. The next look from the open page restarts it.
  if (run.nudge && !run._fresh) return
  try {
    await fetch(`${run.origin}/api/youtube/runs?op=tick&id=${encodeURIComponent(run.id)}&k=${encodeURIComponent(run.tickKey)}`, {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
    })
  } catch (_) {} // the abort is expected: the tick keeps running on its own
}

/** True when a token won't last through one more step. Tokens that don't say when they end are left alone. */
export function tokenTooShort(token, now = Date.now()) {
  const exp = jwtExpMs(token)
  return !!exp && exp - now < AUTH_MARGIN_MS
}

/**
 * The newest access token known for a run: from a look at it, or from its start. A daily series episode
 * (lib/series.js) is made with nobody signed in, so it gets a fresh series pass whenever its token runs short.
 */
async function runToken(run, now = Date.now()) {
  let best = ''
  for (const rec of [run.auth, await kvGetJson(authKey(run.id))]) {
    try {
      const t = rec ? String(decryptRecord(rec).access_token || '') : ''
      if (t && (!best || jwtExpMs(t) > jwtExpMs(best))) best = t
    } catch (_) {}
  }
  if (run.series?.sub && (!best || tokenTooShort(best, now)) && seriesPassConfigured()) {
    try { best = mintSeriesPass({ sub: run.series.sub, email: run.series.email || '' }, { now }) } catch (_) {}
  }
  return best
}

/** The owner looked at a running run: keep their token if it outlasts the one it has. Sets run.needsToken for the page. */
async function lendToken(run, token) {
  if (run?.status !== 'running') return
  let best = await runToken(run)
  if (token && (!best || jwtExpMs(token) > jwtExpMs(best))) {
    if (await kvSetJsonTtl(authKey(run.id), encryptRecord({ access_token: token }), TTL)) best = token
  }
  run.needsToken = tokenTooShort(best)
  // It was waiting for exactly this: carry on now.
  if (run.waitingSince && !run.needsToken) { run._fresh = true; await kick(run) }
}

/** What the page gets, with whether the run needs a newer sign-in from it. */
const viewOf = (run) => (run ? { ...publicRun(run), waiting: !!run.needsToken } : null)

/** Network for the engine, as the user who started the run. */
function makeIo(run, accessToken) {
  const urlFor = (base, path) => {
    if (base === 'upstream') return UPSTREAM + path
    if (base === 'gate') return run.origin + gateHref(path)
    return run.origin + path
  }
  async function call(base, method, path, body, { timeoutMs = 60000 } = {}) {
    const res = await fetch(urlFor(base, path), {
      method,
      headers: { Authorization: 'Bearer ' + accessToken, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    })
    const text = await res.text()
    let data = null
    try { data = text ? JSON.parse(text) : {} } catch (_) { data = null }
    if (!res.ok) {
      const err = new Error((data && (data.message || data.error)) || `Request failed (${res.status})`)
      err.status = res.status
      err.body = data
      err.raw = text
      throw err
    }
    return data ?? text
  }
  // Saving the MP4 needs the gate secret. A copy of the site without it (localhost) asks its own save-render
  // route instead, which the local preview hands to the live site with the user's sign-in.
  const saveRender = Object.keys(gateSecretHeader()).length
    ? async (jobId, title) => (await saveRenderOnRailway(accessToken, jobId, title)).url
    : async (jobId, title) => (await call('self', 'POST', '/api/youtube/runs?op=save-render', { jobId, title: title || '' }, { timeoutMs: 280000 }))?.url
  return {
    call,
    saveRender,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    budgetMs: STEP_BUDGET_MS,
    // For the thumbnail brief (lib/run-extras.js); the picture itself is drawn and charged through the user's call.
    falKey: String(process.env.FAL_KEY || process.env.FAL_API_KEY || '').replace(/^Key\s+/i, '').trim(),
  }
}

async function tick(id, key) {
  let run = await load(id)
  if (!run || !key || key !== run.tickKey) return { status: 404, body: { error: 'No such run' } }
  if (run.status !== 'running') return { status: 200, body: { stage: run.stage, status: run.status } }
  if (!(await kvLock(lockKey(id), LOCK_SECONDS))) return { status: 202, body: { busy: true } }
  let waiting = false
  let saved = true
  try {
    // Read it again now the lock is ours: a step may have finished since, and its work must not be redone.
    run = (await load(id)) || run
    if (run.status !== 'running') return { status: 200, body: { stage: run.stage, status: run.status } }
    if (await noteCancelled(run)) {
      await saveSurely(run)
      return { status: 200, body: { stage: run.stage, status: run.status } }
    }
    const token = await runToken(run)
    waiting = !token || tokenTooShort(token)
    if (waiting) {
      // No step starts on a sign-in that could end part-way. Nothing is lost: it carries on from here.
      if (!run.waitingSince) { run.waitingSince = Date.now(); await save(run) }
    } else {
      if (run.waitingSince) {
        // Waiting doesn't count towards the step's time limit.
        shiftRunClocks(run, Date.now() - run.waitingSince)
        run.waitingSince = 0
        await save(run) // before the step, so looks meanwhile don't start it again
      }
      const io = makeIo(run, token)
      // After each batch of paid work: save it, and stop here if the user cancelled.
      io.checkpoint = async () => {
        const stop = await noteCancelled(run)
        await saveSurely(run, [500, 1500])
        if (stop) throw Object.assign(new Error('Cancelled'), { cancelled: true })
      }
      const was = run.status
      await advanceRun(run, io)
      await noteCancelled(run)
      saved = await saveSurely(run)
      // Just finished: a channel that uploads to YouTube by itself files the upload now.
      if (saved && was === 'running' && run.status === 'done') {
        try { await enqueueAutoUpload(run) } catch (e) { console.warn('[auto-upload] could not file:', String(e?.message || '').slice(0, 120)) }
      }
    }
  } finally {
    await kvDel(lockKey(id))
  }
  if (waiting) return { status: 200, body: { stage: run.stage, status: run.status, waiting: true } }
  // Not saved: starting the next step now would repeat this one. The minute job tries again later.
  if (saved && !run.hold) await kick(run)
  return { status: 200, body: { stage: run.stage, status: run.status, ...(run.hold ? { hold: run.hold } : {}) } }
}

async function owned(req, id) {
  const { user, token } = await requireUser(req)
  const run = await load(id)
  if (!run || run.owner !== ownerOf(user)) {
    const err = new Error('No such run')
    err.status = 404
    throw err
  }
  return { run, token }
}

/** True when this deployment can make videos on the server. */
export function serverRunsOn() {
  return kvConfigured() && String(process.env.TUBEOPS_SERVER_RUNS || '') === '1'
}

function noRun() {
  const err = new Error('No such run')
  err.status = 404
  return err
}

/** A run this user owns, or a 404. */
export async function ownedRun(user, id) {
  const run = await load(String(id || ''))
  if (!run || run.owner !== ownerOf(user)) throw noRun()
  return run
}

/**
 * Start a video on the server as this user. Shared by the app (/api/youtube/runs?op=start), the MCP connector and
 * daily series (lib/series.js). `origin` is the site the run calls back for its steps and paid work. `series`
 * ({ channel, day, sub, email }) marks a series episode: it renews its own pass, and it doesn't become the
 * account's "latest" video, which the app reopens on its main screen. Returns { status, body }.
 */
export async function startRunFor({ user, token, settings, origin, series = null }) {
  const owner = ownerOf(user)
  if (!owner) return { status: 400, body: { error: 'Your account has no id.' } }
  const latest = await kvGetJson(ownerKey(owner))
  const prev = latest?.id ? await load(latest.id) : null
  if (prev && prev.status === 'running' && prev.settings?.channel === String(settings?.channel || '')) {
    return { status: 409, body: { error: 'The team is still making the last video for this channel.', run: publicRun(prev) } }
  }
  const run = newRun({ id: randomBytes(9).toString('base64url'), owner, settings: settings || {} })
  run.origin = String(origin || '')
  // The plan, for the up-front credit estimate (still pictures cost 2 credits on Plus and Pro).
  try { run.tier = resolveAccess(user)?.tier || '' } catch (_) { run.tier = '' }
  run.tickKey = randomBytes(18).toString('base64url')
  run.auth = encryptRecord({ access_token: token })
  if (series?.sub) {
    run.series = { channel: String(series.channel || ''), day: String(series.day || ''), sub: String(series.sub), email: String(series.email || '') }
    // Made with Make now: posted private (default), public, or not at all, instead of on the daily schedule.
    if (series.now) { run.series.now = true; run.series.post = ['public', 'none'].includes(series.post) ? series.post : 'private' }
  }
  // Uploads to YouTube by itself: draw the thumbnail before the video is called done (video-run.js thumb stage).
  try { run.ytThumb = run.series?.post !== 'none' && !!(await autoSettingsFor(owner, run.settings.channel))?.thumbnail } catch (_) { run.ytThumb = false }
  if (!(await save(run))) return { status: 503, body: { error: 'Could not save the run. Try again.' } }
  if (!run.series) await kvSetJsonTtl(ownerKey(owner), { id: run.id, channel: run.settings.channel, at: Date.now() }, TTL)
  await trackActive(run.id)
  await kick(run)
  return { status: 201, body: { run: publicRun(run) } }
}

/** A signed-in look at a run: lends the newer sign-in and restarts it if it went quiet. */
export async function lookAtRunFor({ user, token, id }) {
  const run = await ownedRun(user, id)
  await lendToken(run, token)
  if (run.status === 'running' && !run.hold && !run.waitingSince && (run.nudge || Date.now() - (run.updated || 0) > STALE_MS)) { run._fresh = true; await kick(run) }
  return viewOf(run)
}

/**
 * Change a run that is waiting for the creator (its script or scenes), and optionally carry on.
 * `change(run)` edits it in place and may throw. Returns the run as the page sees it.
 */
export async function changeHeldRun({ user, token, id, change, carryOn = false }) {
  const run = await ownedRun(user, id)
  if (run.status !== 'running' || !run.hold) {
    const err = new Error(run.status === 'running' ? 'This video is not waiting for a check right now.' : 'This video has finished or stopped.')
    err.status = 409
    throw err
  }
  if (!(await kvLock(lockKey(run.id), 30))) {
    const err = new Error('The video is busy for a moment. Try again.')
    err.status = 409
    throw err
  }
  let fresh
  try {
    fresh = (await load(run.id)) || run
    if (!fresh.hold) { const err = new Error('This video is not waiting for a check right now.'); err.status = 409; throw err }
    if (typeof change === 'function') change(fresh)
    if (carryOn) continueHeld(fresh)
    fresh.updated = Date.now()
    if (!(await saveSurely(fresh))) { const err = new Error('Could not save the change. Try again.'); err.status = 503; throw err }
  } finally {
    await kvDel(lockKey(run.id))
  }
  if (carryOn) {
    await lendToken(fresh, token)
    await trackActive(fresh.id)
    fresh._fresh = true
    await kick(fresh)
  }
  return viewOf(fresh)
}

/** Stop a run that is still being made. */
export async function cancelRunFor({ user, id }) {
  const run = await ownedRun(user, id)
  if (run.status === 'running') {
    await kvSetJsonTtl(cancelKey(run.id), { at: Date.now() }, TTL)
    run.status = 'cancelled'
    run.stage = 'cancelled'
    run.updated = Date.now()
    await save(run)
  }
  return publicRun(run)
}

/** `parts` is the path after /api/youtube/runs, e.g. ['abc', 'tick']. */
/**
 * POST /api/youtube/runs?op=save-render { jobId, title }: Railway puts a finished render straight in storage and
 * we pass its link back. The video itself never comes through here. Needs no Redis.
 */
async function saveRenderForUser(req, res) {
  const { token } = await requireUser(req)
  const body = await readJson(req)
  const { url } = await saveRenderOnRailway(token, body?.jobId, String(body?.title || ''))
  return send(res, 200, { url })
}

export async function handleRuns(req, res, parts) {
  if (req.method === 'POST' && String(req.url || '').includes('op=save-render')) {
    try { return await saveRenderForUser(req, res) } catch (e) { return send(res, e.status || 500, e.body || { error: e.message || 'Could not save the video.' }) }
  }
  // Server-made videos need shared storage AND their own switch, so turning on shared storage
  // (for credits, refunds and paid status) doesn't also move every video to the server.
  if (!serverRunsOn()) return send(res, 501, { error: 'Background runs are not set up on this deployment.', code: 'runs_off' })
  const query = new URLSearchParams(String(req.url || '').split('?')[1] || '')
  // Vercel only routes one segment after /api/youtube, so the live form is
  // /api/youtube/runs?op=start|latest|cancel|tick&id=…; the path form still works locally.
  if (!parts.length && (query.get('op') || query.get('id'))) {
    const op = query.get('op') || ''
    const id = query.get('id') || ''
    parts = op === 'start' || op === 'latest' ? [op] : id ? (op ? [id, op] : [id]) : []
  }
  try {
    // POST /api/youtube/runs/:id/tick — the engine's own hand-off.
    if (req.method === 'POST' && parts.length === 2 && parts[1] === 'tick') {
      const out = await tick(parts[0], query.get('k'))
      return send(res, out.status, out.body)
    }

    // POST /api/youtube/runs/start — start a run as the signed-in user.
    if (req.method === 'POST' && parts.length === 1 && parts[0] === 'start') {
      const { user, token } = await requireUser(req)
      const body = await readJson(req)
      const out = await startRunFor({ user, token, settings: body?.settings, origin: originOf(req) })
      return send(res, out.status, out.body)
    }

    // GET /api/youtube/runs/latest
    if (req.method === 'GET' && parts.length === 1 && parts[0] === 'latest') {
      const { user, token } = await requireUser(req)
      const latest = await kvGetJson(ownerKey(ownerOf(user)))
      const run = latest?.id ? await load(latest.id) : null
      await lendToken(run, token)
      if (run && run.status === 'running' && !run.hold && !run.waitingSince && (run.nudge || Date.now() - (run.updated || 0) > STALE_MS)) { run._fresh = true; await kick(run) }
      return send(res, 200, { run: viewOf(run) })
    }

    // GET /api/youtube/runs/:id
    if (req.method === 'GET' && parts.length === 1) {
      const { user, token } = await requireUser(req)
      return send(res, 200, { run: await lookAtRunFor({ user, token, id: parts[0] }) })
    }

    // GET /api/youtube/runs/:id/edit — a finished video's scenes and narration, for the editor.
    if (req.method === 'GET' && parts.length === 2 && parts[1] === 'edit') {
      const { run } = await owned(req, parts[0])
      const edit = editRecord(run)
      if (!edit) return send(res, 409, { error: run.status === 'done' ? 'This video has no scenes to edit.' : 'This video is not finished yet.' })
      return send(res, 200, { edit })
    }

    // POST /api/youtube/runs/:id/cancel
    if (req.method === 'POST' && parts.length === 2 && parts[1] === 'cancel') {
      const { user } = await requireUser(req)
      return send(res, 200, { run: await cancelRunFor({ user, id: parts[0] }) })
    }

    return send(res, 404, { error: 'Not found' })
  } catch (e) {
    return send(res, e.status || 500, e.body || { error: e.message || 'Something went wrong' })
  }
}

export const _test = { originOf, makeIo, tick, lendToken, runKey, authKey, runToken, ownerKey }
