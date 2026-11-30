// Scene clips are made in 768p, then upscaled to 1080p: about 60% of the price of making them in 1080p.
// Server-only. Upscaling costs money for every second, so it is never something a page can ask for:
// api/generate/image-status.js starts it when a paid scene clip is ready, once per clip.
import { checkFalJob } from './scene-agent.js'
import { kvConfigured, kvGet, kvLock, kvReadJson, kvSetJsonTtl } from './kv.js'

const APP = 'fal-ai/bytedance-upscaler'
const NS = 'vidso:upscale:'
const TTL_SECONDS = 3 * 24 * 60 * 60 // as long as a clip's handle lasts
/** After this the clip is used as it is. Upscaling takes 70 to 150 seconds, and pages wait 15 minutes in all. */
export const UPSCALE_WAIT_MS = 10 * 60 * 1000

// "fast" draws white outlines around drawn lines; "standard" with the AI video preset doesn't (compared Dec 2026).
export const upscaleInput = (url) => ({ video_url: url, target_resolution: '1080p', target_fps: 24, enhancement_tier: 'standard', enhancement_preset: 'aigc' })

const local = globalThis.__vidsoUpscales || (globalThis.__vidsoUpscales = new Map())
export function _resetUpscalesForTests() { local.clear() }

const store = {
  read: async (key) => (kvConfigured() ? kvReadJson(key) : local.get(key) || null), // undefined when the store is down
  save: async (key, value) => (kvConfigured() ? kvSetJsonTtl(key, value, TTL_SECONDS) : !!local.set(key, value)),
  /** True only for the first caller. The lock's value is when it was taken. */
  claim: async (key, now) => {
    if (kvConfigured()) return kvLock(key, TTL_SECONDS)
    if (local.has(key)) return false
    local.set(key, now)
    return true
  },
  claimedAt: async (key) => Number(kvConfigured() ? await kvGet(key) : local.get(key)) || 0,
}

/**
 * Move one clip along: start its upscale, or check on it.
 * { pending: true } while it runs, { url } when done, { failed: true } when the original clip should be used.
 * Whatever goes wrong, an upscale is never started twice for the same clip (`rid`, fal's id for it).
 */
export async function upscaleClip({ rid, url, falKey, now = Date.now(), fetchImpl = fetch }) {
  const key = NS + rid
  const claim = key + ':start'
  let job = await store.read(key)
  if (job === undefined) return { pending: true } // storage is down, so what was started isn't known: look again later
  if (!job) {
    if (!(await store.claim(claim, now))) {
      // Another check is starting it, or its answer was lost.
      const at = await store.claimedAt(claim)
      return at && now - at > UPSCALE_WAIT_MS ? { failed: true } : { pending: true }
    }
    try {
      const res = await fetchImpl(`https://queue.fal.run/${APP}/upscale/video`, {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify(upscaleInput(url)),
        signal: AbortSignal.timeout(12000),
      })
      const data = await res.json().catch(() => ({}))
      job = res.ok && data.request_id ? { id: String(data.request_id), at: now } : { failed: true }
    } catch (_) {
      job = { failed: true } // it may have started, so it isn't asked for again
    }
    await store.save(key, job)
    return job.failed ? { failed: true } : { pending: true }
  }
  if (job.failed) return { failed: true }
  if (job.url) return { url: job.url }
  try {
    const out = await checkFalJob({ app: APP, id: job.id, falKey, fetchImpl })
    if (out.url) {
      await store.save(key, { ...job, url: out.url })
      return { url: out.url }
    }
  } catch (e) {
    if (e?.terminal) {
      await store.save(key, { ...job, failed: true })
      return { failed: true }
    }
  }
  if (now - job.at <= UPSCALE_WAIT_MS) return { pending: true }
  await store.save(key, { ...job, failed: true }) // so every later check gives the same answer
  return { failed: true }
}
