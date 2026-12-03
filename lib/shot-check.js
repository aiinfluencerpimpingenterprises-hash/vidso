// Every film shot (lib/film.js) is looked at for a broken body (hair or a head apart from its body, a hand that
// belongs to nobody, a third arm) and drawn once more if it has one. Its price covers that.
// Server-only: like lib/clip-upscale.js, a page can never ask for a check or a redraw. api/generate/image-status.js
// starts them when a paid shot is ready, once each, and whatever goes wrong the shot is used as it was drawn.
import { onceStore } from './once-store.js'
import { urlsFromFalResult } from './fal-image.js'

const APP = 'openrouter/router'
const MODEL = 'google/gemini-2.5-pro'
const NS = 'vidso:shotcheck:'
const TTL_SECONDS = 3 * 24 * 60 * 60 // as long as a job's handle lasts
/** After this long, a check or a redraw is given up and the picture is used as it is. */
export const CHECK_WAIT_MS = 75 * 1000
export const REDRAW_WAIT_MS = 150 * 1000

// It sees only the picture. Shown what was asked for, it turned down 16 good pictures out of 21 over small
// differences; looking for broken bodies alone, it caught the real one twice and turned down none of 20.
export const CHECK_PROMPT = [
  'Look at this frame from an animated film. Someone will see it for three seconds. Find drawing mistakes that make a body look broken.',
  'Follow every arm, hand, leg and head to the body it joins. Follow the hair to a head. Body parts may run off the edge of the frame, and an arm may come in from the edge: that is normal framing. A close-up of only hands or feet is normal too. So are a blank face, a simple or stick-figure body, a toy, puppet or mannequin body, a picture made of cut-out pieces, and an animal.',
  'It is broken only if: hair or a head is held or floating apart from its body; a hand or arm starts in the middle of the picture with no body; one person has three arms, three hands or two heads; or a limb joins or bends somewhere impossible.',
  'Ignore the story, objects, style, light and what anyone is doing.',
  'Return JSON only: {"parts":"each visible body part and what it joins, under 50 words","broken":false,"why":"under 12 words, or empty"}',
].join('\n')

const store = onceStore(NS, TTL_SECONDS)
export const _resetShotChecksForTests = () => store.clear()

/** What is needed to draw this shot again, kept on our side. False when it couldn't be saved: it just won't be checked. */
export const rememberShot = (rid, { endpoint, input }) => store.save(rid + ':input', { endpoint, input })

async function start(endpoint, input, { falKey, fetchImpl }) {
  const res = await fetchImpl('https://queue.fal.run/' + endpoint, {
    method: 'POST',
    headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(10000),
  })
  const data = await res.json().catch(() => ({}))
  const ours = (u) => /^https:\/\/queue\.fal\.run\//.test(String(u || ''))
  return res.ok && ours(data.status_url) && ours(data.response_url) ? { status: data.status_url, response: data.response_url } : null
}

/** { pending } while it runs, { data } when done, { failed } when it won't be. */
async function look(at, { falKey, fetchImpl }) {
  const headers = { Authorization: 'Key ' + falKey }
  const opts = () => ({ headers, signal: AbortSignal.timeout(8000) })
  const st = await (await fetchImpl(at.status, opts())).json()
  if (st.status !== 'COMPLETED') return /FAILED|CANCEL|ERROR/i.test(String(st.status || '')) ? { failed: true } : { pending: true }
  if (st.error) return { failed: true }
  const res = await fetchImpl(at.response, opts())
  return res.ok ? { data: await res.json() } : res.status >= 500 ? { pending: true } : { failed: true }
}

/** True only when the checker clearly says the body is broken. */
export function saysBroken(output) {
  const m = String(output || '').match(/\{[\s\S]*\}/)
  try { return m ? JSON.parse(m[0]).broken === true : false } catch { return false }
}

/**
 * Move one shot along. { pending: true } while it is checked or redrawn, else { url }, with `redrawn` when it was.
 * Nothing is started twice for the same shot (`rid`, fal's id for it).
 */
export async function checkShot({ rid, url, falKey, now = Date.now(), fetchImpl = fetch }) {
  const io = { falKey, fetchImpl }
  const finish = async (out) => {
    await store.save(rid, { stage: 'done', at: now, ...out }) // so every later look gives the same picture
    return out
  }
  const job = await store.read(rid)
  if (job === undefined) return { pending: true } // storage is down, so what was started isn't known: look again later
  if (!job) {
    if (!(await store.claim(rid + ':check', now))) {
      // Another request is starting it, or its answer was lost.
      const at = await store.claimedAt(rid + ':check')
      return at && now - at > CHECK_WAIT_MS ? { url } : { pending: true }
    }
    let check = null
    try { check = await start(APP + '/vision', { model: MODEL, reasoning: true, prompt: CHECK_PROMPT, image_urls: [url] }, io) } catch (_) {}
    if (!check) return finish({ url })
    await store.save(rid, { stage: 'check', at: now, ...check })
    return { pending: true }
  }
  if (job.stage === 'done') return { url: job.url || url, ...(job.redrawn ? { redrawn: true } : {}) }

  let seen = { pending: true }
  try { seen = await look(job, io) } catch (_) {}
  if (seen.pending) return now - job.at > (job.stage === 'check' ? CHECK_WAIT_MS : REDRAW_WAIT_MS) ? finish({ url }) : { pending: true }

  if (job.stage === 'redraw') {
    const again = seen.data ? urlsFromFalResult(seen.data)[0] : ''
    return finish(again ? { url: again, redrawn: true } : { url })
  }
  if (!seen.data || !saysBroken(seen.data.output)) return finish({ url })
  if (!(await store.claim(rid + ':redraw', now))) {
    const at = await store.claimedAt(rid + ':redraw')
    return at && now - at > REDRAW_WAIT_MS ? { url } : { pending: true }
  }
  let redraw = null
  try {
    const saved = await store.read(rid + ':input')
    if (saved?.endpoint && saved.input) redraw = await start(saved.endpoint, saved.input, io)
  } catch (_) {}
  if (!redraw) return finish({ url })
  await store.save(rid, { stage: 'redraw', at: now, ...redraw })
  return { pending: true }
}
