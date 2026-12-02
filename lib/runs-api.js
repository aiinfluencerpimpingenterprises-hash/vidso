/**
 * Server-side video runs (lib/video-run.js), so a video keeps being made after
 * the tab is closed. Served by the /api/youtube function (Vercel's function cap)
 * under /api/youtube/runs/…:
 *
 *   POST /api/youtube/runs/start           start a run  { settings }                  (Bearer)
 *   GET  /api/youtube/runs/latest          the signed-in user's newest run            (Bearer)
 *   GET  /api/youtube/runs/:id             one run's progress                         (Bearer, owner)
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
import { generationFileName } from './files-gallery.js'
import { newRun, advanceRun, publicRun, shiftRunClocks } from './video-run.js'
import { resolveAccess } from './enforce.js'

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
const ownerOf = (user) => String(user?.id || user?.user_id || user?.email || '').trim()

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
  return { ok: true, tracked: Object.keys(keep).length, restarted: restart.length }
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

/** The newest access token known for a run: from a look at it, or from its start. */
async function runToken(run) {
  let best = ''
  for (const rec of [run.auth, await kvGetJson(authKey(run.id))]) {
    try {
      const t = rec ? String(decryptRecord(rec).access_token || '') : ''
      if (t && (!best || jwtExpMs(t) > jwtExpMs(best))) best = t
    } catch (_) {}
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
  async function saveRender(jobId, title) {
    // The download is a plain GET, so a dropped connection or busy gateway gets two more tries.
    let dl
    for (let attempt = 0; ; attempt++) {
      try {
        dl = await fetch(`${UPSTREAM}/api/faceless/render/${encodeURIComponent(jobId)}/download`, {
          headers: { Authorization: 'Bearer ' + accessToken },
          signal: AbortSignal.timeout(120000),
        })
        if (attempt < 2 && [502, 503, 504].includes(dl.status)) throw Object.assign(new Error('busy'), { retry: true })
        break
      } catch (e) {
        if (attempt >= 2 || e?.name === 'TimeoutError' || (!e?.retry && e?.name === 'AbortError')) throw e
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt))
      }
    }
    if (!dl.ok) throw new Error('Could not fetch the finished video.')
    const blob = await dl.blob()
    const fd = new FormData()
    fd.append('file', new Blob([await blob.arrayBuffer()], { type: blob.type || 'video/mp4' }), generationFileName('longform', title))
    const up = await fetch(UPSTREAM + '/api/upload', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + accessToken },
      body: fd,
      signal: AbortSignal.timeout(120000),
    })
    const rec = await up.json().catch(() => ({}))
    if (!up.ok) throw new Error(rec.message || rec.error || 'Could not save the video to My Files.')
    return rec?.url || rec?.file?.url || rec?.storage_url || rec?.file_url || ''
  }
  return {
    call,
    saveRender,
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    budgetMs: STEP_BUDGET_MS,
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
      await advanceRun(run, io)
      await noteCancelled(run)
      saved = await saveSurely(run)
    }
  } finally {
    await kvDel(lockKey(id))
  }
  if (waiting) return { status: 200, body: { stage: run.stage, status: run.status, waiting: true } }
  // Not saved: starting the next step now would repeat this one. The minute job tries again later.
  if (saved) await kick(run)
  return { status: 200, body: { stage: run.stage, status: run.status } }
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

/** `parts` is the path after /api/youtube/runs, e.g. ['abc', 'tick']. */
/**
 * POST /api/youtube/runs?op=save-render { jobId, title }: the server copies a finished
 * render into My Files and returns its link, so the browser never has to pull the
 * whole MP4 through the /rapi proxy. Needs no Redis.
 */
async function saveRenderForUser(req, res) {
  const { token } = await requireUser(req)
  const body = await readJson(req)
  const jobId = String(body?.jobId || '').trim()
  if (!/^[\w-]{4,80}$/.test(jobId)) return send(res, 400, { error: 'Missing render id.' })
  const auth = { Authorization: 'Bearer ' + token }
  // One budget for download + upload that ends before the 300s function limit, so a
  // long video fails with a clear message instead of the function being killed.
  const deadline = Date.now() + 280000
  const left = () => Math.max(10000, deadline - Date.now())
  const dl = await fetch(`${UPSTREAM}/api/faceless/render/${encodeURIComponent(jobId)}/download`, { headers: auth, signal: AbortSignal.timeout(Math.min(150000, left())) })
  if (!dl.ok) return send(res, dl.status === 404 ? 404 : 502, { error: dl.status === 404 ? 'That render is not ready or has expired.' : 'Could not fetch the finished video.' })
  const type = dl.headers.get('content-type') || 'video/mp4'
  const bytes = await dl.arrayBuffer() // held once, not copied into a second buffer
  const fd = new FormData()
  fd.append('file', new Blob([bytes], { type }), generationFileName('longform', String(body?.title || '')))
  const up = await fetch(UPSTREAM + '/api/upload', { method: 'POST', headers: auth, body: fd, signal: AbortSignal.timeout(left()) })
  const rec = await up.json().catch(() => ({}))
  const url = rec?.url || rec?.file?.url || rec?.storage_url || rec?.file_url || ''
  if (!up.ok || !url) return send(res, 502, { error: rec.message || rec.error || 'Could not save the video to My Files.' })
  return send(res, 200, { url })
}

export async function handleRuns(req, res, parts) {
  if (req.method === 'POST' && String(req.url || '').includes('op=save-render')) {
    try { return await saveRenderForUser(req, res) } catch (e) { return send(res, e.status || 500, e.body || { error: e.message || 'Could not save the video.' }) }
  }
  // Server-made videos need shared storage AND their own switch, so turning on shared storage
  // (for credits, refunds and paid status) doesn't also move every video to the server.
  if (!kvConfigured() || String(process.env.TUBEOPS_SERVER_RUNS || '') !== '1') return send(res, 501, { error: 'Background runs are not set up on this deployment.', code: 'runs_off' })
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
      const owner = ownerOf(user)
      if (!owner) return send(res, 400, { error: 'Your account has no id.' })
      const latest = await kvGetJson(ownerKey(owner))
      const prev = latest?.id ? await load(latest.id) : null
      if (prev && prev.status === 'running' && prev.settings?.channel === String(body?.settings?.channel || '')) {
        return send(res, 409, { error: 'The team is still making the last video for this channel.', run: publicRun(prev) })
      }
      const run = newRun({ id: randomBytes(9).toString('base64url'), owner, settings: body.settings || {} })
      run.origin = originOf(req)
      // The plan, for the up-front credit estimate (still pictures cost 2 credits on Plus and Pro).
      try { run.tier = resolveAccess(user)?.tier || '' } catch (_) { run.tier = '' }
      run.tickKey = randomBytes(18).toString('base64url')
      run.auth = encryptRecord({ access_token: token })
      if (!(await save(run))) return send(res, 503, { error: 'Could not save the run. Try again.' })
      await kvSetJsonTtl(ownerKey(owner), { id: run.id, channel: run.settings.channel, at: Date.now() }, TTL)
      await trackActive(run.id)
      await kick(run)
      return send(res, 201, { run: publicRun(run) })
    }

    // GET /api/youtube/runs/latest
    if (req.method === 'GET' && parts.length === 1 && parts[0] === 'latest') {
      const { user, token } = await requireUser(req)
      const latest = await kvGetJson(ownerKey(ownerOf(user)))
      const run = latest?.id ? await load(latest.id) : null
      await lendToken(run, token)
      if (run && run.status === 'running' && !run.waitingSince && (run.nudge || Date.now() - (run.updated || 0) > STALE_MS)) { run._fresh = true; await kick(run) }
      return send(res, 200, { run: viewOf(run) })
    }

    // GET /api/youtube/runs/:id
    if (req.method === 'GET' && parts.length === 1) {
      const { run, token } = await owned(req, parts[0])
      await lendToken(run, token)
      if (run.status === 'running' && !run.waitingSince && (run.nudge || Date.now() - (run.updated || 0) > STALE_MS)) { run._fresh = true; await kick(run) }
      return send(res, 200, { run: viewOf(run) })
    }

    // POST /api/youtube/runs/:id/cancel
    if (req.method === 'POST' && parts.length === 2 && parts[1] === 'cancel') {
      const { run } = await owned(req, parts[0])
      if (run.status === 'running') {
        await kvSetJsonTtl(cancelKey(run.id), { at: Date.now() }, TTL)
        run.status = 'cancelled'
        run.stage = 'cancelled'
        run.updated = Date.now()
        await save(run)
      }
      return send(res, 200, { run: publicRun(run) })
    }

    return send(res, 404, { error: 'Not found' })
  } catch (e) {
    return send(res, e.status || 500, e.body || { error: e.message || 'Something went wrong' })
  }
}

export const _test = { originOf, makeIo, tick, lendToken, runKey, authKey }
