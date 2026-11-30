/**
 * The credits a video is going to use, taken off the balance people see the moment they press Create.
 *
 * The server charges as it goes (narration, then each clip), so the balance used to move late and a little
 * at a time. This only changes what is shown: the server still decides what is charged. As real charges
 * arrive they use up the hold, so nothing is counted twice, and at the end only the real balance is left.
 */
const KEY = 'tubeops_credit_hold'
const MAX_AGE_MS = 3 * 60 * 60 * 1000

let hold = null
const whole = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : null)
function store() {
  try {
    // Only a video made on the server outlives this page, so only that hold is kept through a reload.
    // `settling` is about this page only: saved, it would stop the next page from finishing the job.
    if (hold?.runId) localStorage.setItem(KEY, JSON.stringify({ ...hold, settling: undefined }))
    else localStorage.removeItem(KEY)
  } catch (_) {}
}
function load() {
  try {
    const h = JSON.parse(localStorage.getItem(KEY) || 'null')
    if (h && h.runId && h.who && whole(h.cost) && whole(h.used) != null) return h
  } catch (_) {}
  return null
}
hold = load()

/** Hold `cost` credits for `who`, who had used `used` so far. null when there is nothing sensible to hold. */
export function startHold({ who, cost, used, now = Date.now() } = {}) {
  hold = who && whole(cost) && whole(used) != null ? { who: String(who), cost: whole(cost), used: whole(used), at: now } : null
  store()
  return hold
}
/** This account's hold, or null. */
export function getHold(who, now = Date.now()) {
  if (!hold) return null
  if (now - hold.at > MAX_AGE_MS) { clearHold(); return null }
  return hold.who === String(who || '') ? hold : null
}
/** The run it belongs to, or a fresher count of what had been used when it started. Ignored for an older hold. */
export function updateHold(of, patch) {
  if (!hold || hold !== of) return
  Object.assign(hold, patch)
  store()
}
/** With `of`, only if that is still the current hold: a late answer never clears a newer video's. */
export function clearHold(of) {
  if (of && hold !== of) return
  hold = null
  store()
}
/** How many credits still have to come off what the server says is left. */
export function pendingCredits(h, used) {
  const now = whole(used)
  // Fewer used than at the start: a new month began, so the old count says nothing about this one.
  if (!h || now == null || now < h.used) return 0
  return Math.max(0, h.used + h.cost - now)
}
