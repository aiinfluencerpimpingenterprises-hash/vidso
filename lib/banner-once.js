/**
 * Buys one banner for a channel, ever, in this browser. A note is written before anything starts, and the job it
 * started is added to it, so a reload part-way waits for that same job instead of paying for another one
 * (banners used to be drawn again on every visit that ended early, Dec 2026).
 * `start(onStart)` buys one, calling onStart(job) once it is running; `wait(job)` waits for one that already is.
 * Resolves the picture's address, or '' when there is none and none will be bought.
 */
const WAIT_FOR_MS = 3 * 24 * 60 * 60 * 1000 // as long as a job can be collected

export async function bannerOnce({ key, start, wait, store = globalThis.localStorage, now = Date.now() }) {
  const read = () => { try { return JSON.parse(store.getItem(key) || 'null') } catch (_) { return { done: true } } }
  const write = (note) => { try { store.setItem(key, JSON.stringify(note)); return true } catch (_) { return false } }
  const note = read()
  if (note) {
    if (note.url) return note.url // drawn before, but it never reached the channel
    if (note.done || !note.job || now - note.at > WAIT_FOR_MS) return ''
    try {
      const url = (await wait(note.job))?.urls?.[0] || ''
      if (url) write({ at: note.at, done: true, url })
      return url
    } catch (e) {
      if (e?.status === 422) write({ at: note.at, done: true }) // it failed for good, and its credits went back
      return ''
    }
  }
  // With nowhere to keep the note, a banner would be bought on every visit.
  if (!write({ at: now })) return ''
  let started = false
  try {
    const data = await start((job) => { started = true; write({ at: now, job }) })
    const url = data?.urls?.[0] || ''
    write({ at: now, done: true, ...(url ? { url } : {}) })
    return url
  } catch (e) {
    // Refused before it started (out of credits, signed out, busy): nothing was bought, so a later visit may try.
    // A dropped connection says nothing about whether it started, so that keeps the note.
    if (!started && Number(e?.status) >= 400) { try { store.removeItem(key) } catch (_) {} }
    else if (e?.status === 422) write({ at: now, done: true })
    throw e
  }
}
