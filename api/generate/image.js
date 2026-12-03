import { SCENE_IMAGE_MODEL, SCENE_RESOLUTION, falImageInput, imageModelById } from '../../lib/fal-image.js'
import { falVideoInput } from '../../lib/fal-video.js'
import { evaluateFeature, evaluatePlan, evaluateStudioCredits, resolveAccess, toHttp } from '../../lib/enforce.js'
import { creditCharge, usesSceneAllowance } from '../../lib/studio-credits.js'
import { addSceneAllowance, hydrateUsage, releaseStudioCredits, reserveStudioCredits, takeSceneAllowance } from '../../lib/usage-store.js'
import { cors, readJson, requireUser, send } from '../_lib/http.js'
import { falJobHandle } from '../_lib/fal-job.js'
import { FILM_IMAGE_MODEL } from '../../lib/film.js'
import { rememberShot } from '../../lib/shot-check.js'

export const config = { maxDuration: 30 }

function falKey() {
  return String(process.env.FAL_KEY || process.env.FAL_API_KEY || '').replace(/^Key\s+/i, '').trim()
}

export default async function handler(req, res) {
  cors(req, res)
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    return res.end()
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })

  let user
  try {
    ;({ user } = await requireUser(req))
  } catch (e) {
    return send(res, e.status || 401, e.body || { error: e.message || 'Unauthorized' })
  }

  const plan = evaluatePlan(user)
  if (!plan.ok) return send(res, plan.status || 401, { error: plan.message, code: plan.code })

  const key = falKey()
  if (!key) return send(res, 501, { error: 'Image generation is not configured on this deployment.' })

  const body = await readJson(req)
  const prompt = String(body.prompt || '').trim()
  if (!prompt) return send(res, 400, { error: 'Enter a prompt' })

  const wantVideo = body.kind === 'video' || body.mode === 'video'
  const quality = String(body.resolution || body.quality || '').toUpperCase()
  if (!wantVideo && quality === '4K') {
    const gate = evaluateFeature({ user, feature: 'image_4k' })
    if (!gate.ok) return send(res, 403, { error: gate.message, code: gate.code, requiredTier: gate.requiredTier })
  }

  // Scenes are drawn at the size their price is for, whatever an older open page asks for: 2K for Nano Banana 2.1
  // (2752x1536), and 1920x1088 for Z-Image if it is ever the scene model again.
  const sceneModel = body.scene === true && imageModelById(body.model)?.id === SCENE_IMAGE_MODEL ? imageModelById(body.model) : null
  const sceneSize = sceneModel ? (sceneModel.zimage ? 'HD' : SCENE_RESOLUTION) : ''
  const imageInput = (numImages) => falImageInput(body.model, prompt, {
    aspect: body.aspect_ratio || body.aspect,
    num_images: numImages,
    resolution: sceneSize || quality || body.resolution,
    image_urls: body.image_urls,
  })
  let built
  try {
    built = wantVideo
      ? falVideoInput(body.model, prompt, {
        aspect: body.aspect_ratio || body.aspect,
        duration: body.duration || body.duration_seconds,
        resolution: String(body.resolution || body.quality || '').toLowerCase(),
        generate_audio: body.generate_audio === true,
        image_urls: Array.isArray(body.image_urls)
          ? body.image_urls
          : (body.image_url ? [body.image_url] : []),
      })
      : imageInput(body.num_images)
  } catch (e) {
    return send(res, 400, { error: e.message, code: e.code })
  }

  // A video's own scenes are already paid for by its minutes, up to its allowance.
  // Redraws past that, character scenes and animation cost credits.
  const free = !wantVideo && usesSceneAllowance({ scene: body.scene === true, model: built.model.id, refs: built.input.image_urls })
    && await takeSceneAllowance(user)
  // One free scene is one picture: never let it carry a batch of four.
  if (free && Number(built.input.num_images) !== 1) {
    try {
      built = imageInput(1)
    } catch (e) {
      try { await addSceneAllowance(user, 1) } catch (_) {}
      return send(res, 400, { error: e.message, code: e.code })
    }
  }

  const { endpoint, input, model, size } = built
  const label = wantVideo ? 'Video' : 'Image'
  // A video's own scene clips are upscaled to 1080p when they are ready (api/generate/image-status.js).
  const upscale = wantVideo && body.scene === true
  // One paid film shot, at its normal size, is checked for broken bodies when it is ready (lib/shot-check.js).
  const film = !wantVideo && body.scene === true && model.id === FILM_IMAGE_MODEL
  const priceOf = (scene) => creditCharge({
    kind: wantVideo ? 'video' : 'image',
    model: model.id,
    duration: body.duration || body.duration_seconds || input.duration,
    resolution: input.resolution || body.resolution || body.quality,
    generateAudio: input.generate_audio === true,
    numImages: input.num_images || body.num_images,
    aspect: input.aspect_ratio || body.aspect_ratio || body.aspect,
    width: size?.width,
    height: size?.height,
    scene,
    // A picture for a still long-form video: 2 credits on Plus and Pro (lib/entitlements.js still_picture_credits).
    still: scene && !wantVideo && body.still_video === true,
    tier: resolveAccess(user)?.tier || '',
  })
  const charge = priceOf(body.scene === true)
  const usage = await hydrateUsage(user)
  const credits = free
    ? { ok: true, charge: 0, limit: 0, remaining: null }
    : evaluateStudioCredits({ user, cost: charge, used: usage.studio_credits_used, carry: usage.credits_carry })
  if (!credits.ok) {
    const http = toHttp(credits)
    return send(res, http.status, http.body)
  }

  // Take the credits before fal starts, atomically, so a burst of parallel
  // requests can't spend past the balance. They go back if fal refuses the job.
  let held = 0
  let remaining = credits.remaining
  if (credits.charge) {
    let hold
    try { hold = await reserveStudioCredits(user, credits.charge, credits.limit) } catch (e) {
      return send(res, e.status || 503, { error: e.message || 'TubeOps is busy right now. Try again in a moment.', code: e.code })
    }
    if (!hold.ok) {
      const again = evaluateStudioCredits({ user, cost: charge, used: hold.used, carry: usage.credits_carry })
      const http = again.ok
        ? { status: 402, body: { ok: false, error: 'credits_exhausted', message: 'Not enough credits left. Another job just used them.' } }
        : toHttp(again)
      return send(res, http.status, http.body)
    }
    held = credits.charge
    remaining = Math.max(0, credits.limit - hold.used)
  }

  // A free scene or held credits that fal never accepted go back, so a failed draw costs nothing.
  const refund = async () => {
    if (free) { try { await addSceneAllowance(user, 1) } catch (_) {} }
    if (held) { try { await releaseStudioCredits(user, held) } catch (_) {} }
  }
  try {
    const falRes = await fetch('https://queue.fal.run/' + endpoint, {
      method: 'POST',
      headers: { Authorization: 'Key ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const text = await falRes.text()
    let data
    try { data = JSON.parse(text) } catch { data = { raw: text } }
    if (!falRes.ok) {
      const errText = Array.isArray(data.detail)
        ? data.detail.map((d) => d.msg || d.message || JSON.stringify(d)).join('; ')
        : (data.detail || data.error || data.raw || (label + ' service ' + falRes.status))
      await refund()
      return send(res, 502, { error: String(errText).slice(0, 400) })
    }
    if (!data.request_id || !data.status_url || !data.response_url) {
      await refund()
      return send(res, 502, { error: 'The ' + label.toLowerCase() + ' service did not return a request handle' })
    }
    const check = film && body.check === true && held > 0 && [SCENE_RESOLUTION, '1K'].includes(input.resolution) && Number(input.num_images) === 1
      && await rememberShot(data.request_id, { endpoint, input }).catch(() => false)
    return send(res, 200, {
      kind: wantVideo ? 'video' : 'image',
      model: model.id,
      endpoint,
      requestId: data.request_id,
      statusUrl: data.status_url,
      responseUrl: data.response_url,
      width: size?.width || null,
      height: size?.height || null,
      creditsCharged: credits.charge,
      creditsRemaining: remaining,
      creditsLimit: credits.limit,
      // Send back to /api/generate/image-status: it lets a failed job give its
      // credits (or free scene) back once, to this user only.
      handle: falJobHandle({ user, requestId: data.request_id, charge: held, free, check, upscale, upscaleCharge: upscale ? Math.min(held, charge - priceOf(false)) : 0 }),
    })
  } catch (e) {
    await refund()
    return send(res, 500, { error: e.message || (label + ' request failed') })
  }
}
