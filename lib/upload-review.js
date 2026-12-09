/**
 * Approve before posting (lib/youtube-auto.js): drawing a held video's thumbnail again from the review pop-up.
 *
 * Drawn the same way, and charged the same way, as the thumbnail a server video gets (lib/video-run.js thumb stage):
 * the brief comes from lib/run-extras.js, the picture from the site's own image routes, called with the creator's
 * sign-in so their credits pay for it. `note` steers it ("bigger text", "show the ship").
 */
import { THUMB_MODEL, thumbnailRequest } from './run-extras.js'
import { loadJob, setReviewThumb } from './youtube-auto.js'
import { kvGetJson } from './kv.js'

const WAIT_MS = 200000

export async function redrawThumbnail({ owner, runId, note = '', token, origin, falKey = '', fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() }) {
  const job = await loadJob(runId)
  if (!job || job.owner !== owner) throw Object.assign(new Error('No upload for that video.'), { status: 404 })
  if (job.status !== 'awaiting') throw Object.assign(new Error('This video has already gone to YouTube.'), { status: 409 })
  const run = await kvGetJson('vrun:' + runId)
  if (!run || run.owner !== owner) throw Object.assign(new Error('This video is no longer kept.'), { status: 404 })

  const call = async (path, body, timeoutMs) => {
    const res = await fetchImpl(origin + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const data = await res.json().catch(() => null)
    if (!res.ok) throw Object.assign(new Error((data && (data.message || data.error)) || 'The thumbnail could not be drawn.'), { status: res.status })
    return data || {}
  }

  const { body } = await thumbnailRequest(run, { note: String(note || '').slice(0, 300), falKey })
  const start = await call('/api/generate/image', body, 60000)
  let url = start?.urls?.[0] || ''
  const until = now() + WAIT_MS
  while (!url && start?.statusUrl && now() < until) {
    await sleep(4000)
    try {
      const st = await call('/api/generate/image-status', { statusUrl: start.statusUrl, responseUrl: start.responseUrl, handle: start.handle || '' }, 28000)
      if (st?.done && st.urls?.[0]) url = st.urls[0]
    } catch (e) {
      if (e?.status === 422) throw Object.assign(new Error('The thumbnail could not be drawn. Its credits went back.'), { status: 502 })
    }
  }
  if (!url) throw Object.assign(new Error('The thumbnail took too long. Try again.'), { status: 504 })
  // Kept in TubeOps' own storage, which is what YouTube's thumbnail upload accepts.
  try {
    const pack = await call('/api/generate/image-save', { url, prompt: body.prompt || '', model: THUMB_MODEL, aspect_ratio: body.aspect_ratio || '16:9', quality: '2K', reference_images: body.image_urls || [] }, 60000)
    url = pack?.items?.[0]?.storage_url || url
  } catch (_) {}
  return setReviewThumb(owner, runId, url)
}
