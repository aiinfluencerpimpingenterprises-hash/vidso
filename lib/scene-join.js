/**
 * Scenes → the render's timeline. Shared by server videos (lib/video-run.js) and the app.
 *
 * The renderer uses only the first 24 pieces of a timeline and plays the last one over and over until
 * the narration ends (a 3:35 Animated video showed one scene for its last two minutes, Nov 2026). So a
 * timeline has at most MAX_PIECES pieces: past that, neighbouring scenes are joined into longer ones.
 *
 * What fal's tools really do (tested on real clips):
 * - compose and merge-videos play every clip in full and ignore the time asked for. The model's "4 second"
 *   clips last 4.46s, so each is trimmed first or the pictures slide out of step with the narration.
 * - merge-videos silently loses whatever differs in shape from the first video, and can't read compose's
 *   stills (one frame each). So everything joined is first made the same size, and stills that get joined
 *   are made frame by frame with images-to-video.
 * - Lengths are counted in whole frames from the start of the video, so rounding never adds up.
 * - The last part of a joined piece runs a little long. The render cuts it off at the piece's end; one
 *   that ended early would flash its first picture.
 */
export const MAX_PIECES = 20
export const JOIN_FPS = 24
const STILLS_PER_PIECE = 40
const MAX_IN_FLIGHT = 12
const MAX_TRIES = 3
const JOB_TIMEOUT_MS = 8 * 60 * 1000
const TAIL_FRAMES = 12

const frameAt = (t) => Math.round((Number(t) || 0) * JOIN_FPS)

/** A short name for a step (cyrb53), so a long video's plan stays small enough to save. */
function shortKey(text) {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/** How many seconds of its slot a clip surely fills. Only newer scenes know the length they were made at. */
const clipCovers = (sc) => (Number(sc.clipSeconds) > 0 ? Number(sc.clipSeconds) + 0.4 : 4.4)

/**
 * The picture a clip's shot falls back to if the clip can't be downloaded when joining (a film whose host refuses the
 * joining service): its own preview frame, or else the nearest picture in the video. '' when there is none.
 */
function stillFor(scenes, sc) {
  if (/^https:\/\//.test(String(sc.thumb || ''))) return sc.thumb
  const list = scenes || []
  const at = list.indexOf(sc)
  for (let d = 1; d < list.length; d++) for (const k of [at - d, at + d]) if (list[k]?.image && /^https:\/\//.test(list[k].image)) return list[k].image
  return ''
}

/** Neighbouring stills together, each clip on its own. */
function unitsOf(scenes) {
  const units = []
  let run = []
  const close = () => {
    if (run.length) units.push({ kind: 'stills', start: run[0].start, end: run[run.length - 1].end, scenes: run, joinable: true })
    run = []
  }
  for (const sc of scenes || []) {
    if (sc.clip) {
      close()
      // The user's own clip, or a scene stretched past its clip, keeps its own piece: the render repeats it to fill the time.
      // `from`: a documentary clip from a long film starts at the second the vision check saw (lib/archive-search.js).
      units.push({ kind: 'clip', start: sc.start, end: sc.end, url: sc.clip, from: Math.max(0, Number(sc.clipStart) || 0), joinable: !sc.own && sc.end - sc.start <= clipCovers(sc), still: stillFor(scenes, sc) })
    } else if (sc.image) {
      run.push(sc)
      if (run.length >= STILLS_PER_PIECE) close()
    }
  }
  close()
  return units
}

/** Neighbours that can be joined, at most `size` together. */
function groupUnits(units, size, force) {
  const groups = []
  let cur = []
  const close = () => { if (cur.length) groups.push(cur); cur = [] }
  for (const u of units) {
    if (!u.joinable && !force) { close(); groups.push([u]); continue }
    cur.push(u)
    if (cur.length >= size) close()
  }
  close()
  return groups
}

/**
 * { pieces, tasks }: pieces are the timeline in order, each with a `url` or the `task` that makes it.
 * Tasks name the ones they wait for in `from`. Plain JSON, so a server video can save it between steps.
 */
/**
 * `viaFrames`: stills are made into video frame by frame, then cropped to the screen, instead of with compose.
 * Documentaries need it: compose failed on runs of real photos of many sizes and kinds ("FFmpeg failed to
 * concatenate keyframes", Dec 2026), while frames-then-crop joined the same mix cleanly.
 */
export function planJoin(scenes, { aspect = '16:9', max = MAX_PIECES, viaFrames = false } = {}) {
  const units = unitsOf(scenes)
  let groups = units.map((u) => [u])
  for (let size = 2; groups.length > max && size <= units.length; size++) groups = groupUnits(units, size, false)
  for (let size = 2; groups.length > max && size <= units.length; size++) groups = groupUnits(units, size, true)

  const tasks = []
  const add = (op, input, from = [], fallback = null) => {
    const key = op + shortKey(JSON.stringify(input) + from.map((i) => tasks[i].key).join('|'))
    const same = tasks.findIndex((t) => t.key === key)
    if (same >= 0) return same
    tasks.push({ op, input, from, key, url: '', job: null, tries: 0, error: '', ...(fallback ? { fallback } : {}) })
    return tasks.length - 1
  }
  // The step that downloads a clip can turn into its still picture instead (stepJoin), held for the clip's frames.
  const stillOf = (u, frames) => (u.still ? [{ url: u.still, frames }] : null)
  const pieces = groups.map((group) => {
    const start = group[0].start
    const end = group[group.length - 1].end
    if (group.length === 1) {
      const u = group[0]
      // A documentary's clips are always cut and then cropped, so a clip that falls back to its picture is cropped too.
      if (u.kind === 'clip' && (u.from || viaFrames)) {
        const frames = Math.max(1, frameAt(end) - frameAt(start)) + TAIL_FRAMES
        return { kind: 'clip', start, end, task: add('fit', { aspect }, [add('trim', { url: u.url, start: u.from, frames }, [], stillOf(u, frames))]) }
      }
      if (u.kind === 'clip') return { kind: 'clip', start, end, url: u.url }
      if (viaFrames) {
        const images = u.scenes.map((sc, n) => ({ url: sc.image, frames: Math.max(1, frameAt(sc.end) - frameAt(sc.start)) + (n === u.scenes.length - 1 ? TAIL_FRAMES : 0) }))
        return { kind: 'stills', start, end, task: add('fit', { aspect }, [add('frames', { images })]) }
      }
      return { kind: 'stills', start, end, task: add('stills', { segments: u.scenes.map((sc) => ({ url: sc.image, ms: Math.round((sc.end - sc.start) * 1000) })) }) }
    }
    const parts = group.map((u, k) => {
      const last = k === group.length - 1
      if (u.kind === 'clip' && (u.from || viaFrames)) {
        // Cut the moment out of the long film first, so only that much is resized.
        const frames = Math.max(1, frameAt(u.end) - frameAt(u.start)) + (last ? TAIL_FRAMES : 0)
        return add('fit', { aspect }, [add('trim', { url: u.url, start: u.from, frames }, [], stillOf(u, frames))])
      }
      if (u.kind === 'clip') {
        const fit = add('fit', { url: u.url, aspect }, [], stillOf(u, Math.max(1, frameAt(u.end) - frameAt(u.start)) + (last ? TAIL_FRAMES : 0)))
        return last ? fit : add('trim', { frames: Math.max(1, frameAt(u.end) - frameAt(u.start)) }, [fit])
      }
      const images = u.scenes.map((sc, n) => ({
        url: sc.image,
        frames: Math.max(1, frameAt(sc.end) - frameAt(sc.start)) + (last && n === u.scenes.length - 1 ? TAIL_FRAMES : 0),
      }))
      return add('fit', { aspect }, [add('frames', { images })])
    })
    return { kind: group.some((u) => u.kind === 'clip') ? 'clip' : 'stills', start, end, task: add('join', { aspect }, parts) }
  })
  return { pieces, tasks }
}

const FATAL = new Set([401, 402, 403, 501, 508]) // sign-in, plan, setup, or the host stopping this chain: not fal's fault

/**
 * Check on running jobs and start the next ones. `call(body)` posts to /api/youtube/compose.
 * A job that really fails or hangs is started again (these cost next to nothing, and the scenes are already
 * paid for), up to 3 times. Returns { done, total, finished }.
 */
export async function stepJoin(plan, call, now = Date.now()) {
  const { tasks } = plan
  // A dropped connection or a busy server isn't the job failing: nothing is counted, the next round asks
  // again, and whoever is waiting has an overall time limit.
  const busy = (e) => { const s = Number(e?.status) || 0; return !s || s === 408 || s === 429 || s >= 500 }
  const missed = (t, e) => {
    if (FATAL.has(Number(e?.status))) throw e
    t.job = null
    t.tries++
    t.error = e?.message || 'fal error'
    if (t.tries < MAX_TRIES) return
    // A clip that can't be downloaded (its host refuses the joining service): that shot becomes its still picture,
    // made the same way as the photos around it, rather than the whole video stopping.
    if (t.fallback && !t.fellBack) {
      t.op = 'frames'
      t.input = { images: t.fallback }
      t.fellBack = true
      t.tries = 0
      t.error = ''
      return
    }
    // Untrimmed is a moment too long inside one piece; losing the whole video over it would be worse.
    if (t.op === 'trim' && t.from.length) { t.url = tasks[t.from[0]].url; return }
    const err = new Error('Joining the scenes failed: ' + t.error)
    err.terminal = true
    throw err
  }
  await Promise.all(tasks.filter((t) => t.job && !t.url).map(async (t) => {
    try {
      const out = await call({ op: t.op, id: t.job.id, ms: t.job.ms })
      if (out?.url) { t.url = out.url; t.job = null } else if (now - t.job.at > JOB_TIMEOUT_MS) missed(t, Object.assign(new Error('it took too long'), { status: 422 }))
    } catch (e) {
      if (e?.terminal) throw e
      if (FATAL.has(Number(e?.status)) || !busy(e) || !t.job) return missed(t, e)
      if (now - t.job.at > JOB_TIMEOUT_MS) missed(t, Object.assign(e, { status: 422 }))
    }
  }))
  const ready = tasks.filter((t) => !t.url && !t.job && t.from.every((i) => tasks[i].url))
  const room = Math.max(0, MAX_IN_FLIGHT - tasks.filter((t) => t.job).length)
  await Promise.all(ready.slice(0, room).map(async (t) => {
    try {
      const urls = t.from.map((i) => tasks[i].url)
      const out = await call({ op: t.op, ...t.input, ...(t.op === 'join' ? { urls } : urls.length ? { url: urls[0] } : {}) })
      if (out?.url) t.url = out.url
      else if (out?.id) t.job = { id: out.id, ms: out.ms, at: now }
      else throw Object.assign(new Error('it did not start'), { status: 422 })
    } catch (e) {
      if (e?.terminal) throw e
      if (FATAL.has(Number(e?.status)) || !busy(e)) missed(t, e)
    }
  }))
  const done = tasks.filter((t) => t.url).length
  return { done, total: tasks.length, finished: done === tasks.length }
}

/** The finished plan as timeline entries for the render. */
export function timelineFromJoin(plan, { styleName = '', model = '' } = {}) {
  return plan.pieces.map((p, k) => {
    const url = p.url || plan.tasks[p.task]?.url || ''
    return { id: 'ai-' + k, url, preview: url, start: p.start, end: p.end, clip_start: 0, provider: 'ai', ...(p.kind === 'clip' ? { model } : {}), query: styleName }
  })
}
