// Credits: the one balance every plan sells (lib/entitlements.js).
// - A video costs 8 credits a minute, charged when its voiceover starts. That
//   covers the script, voice and render.
// - Each scene picture (Nano Banana 2.1, with or without a character) costs 4 credits, redraws too. Until
//   2 Dec 2026 scenes were free Z-Image pictures within an allowance (sceneAllowance, no longer used).
// - Each animated scene costs its clip's Fal price plus upscaling it to 1080p (a 4 second clip is 8
//   credits, a 3 second one 6); a consistent-character
//   scene (Nano Banana with a reference) costs 1; redraws past the allowance 1.
// - A fully animated video has the film look (lib/film.js): each shot's picture (Nano Banana 2) costs 4, which
//   covers checking it and redrawing a bad one, and so does each reference picture.
// - Anything else (Studio images, thumbnails, video clips) costs its Fal list
//   price at $0.025 a credit, rounded up, at least 1. Prices from fal.ai (Nov 2026).

import { ENTITLEMENTS, SCENE_PICTURE_CREDITS, VIDEO_CREDITS_PER_MINUTE, isShortLength, entitlementsFor, normalizeTier, planDisplayName, stillPictureCredits } from './entitlements.js'
import { imageModelById, imageSizeForAspect } from './fal-image.js'
import { SCENE_CHARACTER_MODEL, SCENE_IMAGE_MODEL, SCENE_RESOLUTION, imageModelById as imageSpec } from './fal-image.js'
import { SCENE_ANIMATION_MODEL, clipDurationFor, isFalVideoModel, videoModelById } from './fal-video.js'
import { FOOTAGE_SCENE_SECONDS, footageMaxDrawn, longStills, sceneSeconds, usesFootage, visualModeById, MAX_SCENES } from './visual-styles.js'
import { FILM_IMAGE_MODEL, filmLongestClip, filmRefCount, filmShotCount, usesFilm } from './film.js'
import { planIsActive, withCompedPlan } from './comped.js'
import { resolveUserPlan } from './whop-map.js'

/** Fal cost one credit covers on standalone generations. */
export const CREDIT_USD = 0.025
export { VIDEO_CREDITS_PER_MINUTE }
export const ANIMATION_MIN_CREDITS = 5
export const CHARACTER_SCENE_CREDITS = SCENE_PICTURE_CREDITS
export const SCENE_IMAGE_CREDITS = SCENE_PICTURE_CREDITS
export const FILM_PICTURE_CREDITS = 4

/**
 * Credits for the minutes of a video: 8 a minute (1 per 7.5 seconds), at least 1. A Short (90 seconds or less) pays
 * 1 for its script, voice and render, so a still 30-second Short is 33 credits: 15 on Plus, 30 on Pro (2 Dec 2026).
 */
export function videoCredits(seconds) {
  const n = Number(seconds)
  if (!Number.isFinite(n) || n <= 0) return 0
  if (isShortLength(n)) return 1
  return Math.max(1, Math.ceil((n / 60) * VIDEO_CREDITS_PER_MINUTE - 1e-9))
}

/** As many scenes as planScenes makes: 4 seconds each, or 6 to 8 (7 on average) for a long still video. */
export function sceneCount(seconds, pace, mode = 'cheapest') {
  void pace
  const n = Number(seconds) || 0
  if (n <= 0) return 0
  return Math.min(MAX_SCENES, Math.max(1, Math.round(n / sceneSeconds(n, mode))))
}

/** Free Z-Image scenes a paid video gets: one per scene plus two spare. */
export function sceneAllowance(seconds, pace) {
  const n = sceneCount(seconds, pace)
  return n ? n + 2 : 0
}

/** What animating one scene costs: the clip length that will be made, at the same price it is charged. */
export function sceneAnimationCredits(sceneSeconds) {
  return creditCharge({ kind: 'video', scene: true, model: SCENE_ANIMATION_MODEL, duration: clipDurationFor(SCENE_ANIMATION_MODEL, sceneSeconds) })
}

/**
 * Everything a video will cost, so a run can be refused before anything is spent.
 * What a film-look video costs at most: it never has more shots or references than this. `style` is left out where
 * no style is picked yet (a price list). A copied look is the only thing that makes an animated video without it.
 */
export function estimateVideoCredits({ seconds, pace = 'normal', mode = 'cheapest', character = false, style = '', look = '', tier = '' } = {}) {
  // A documentary (lib/documentary.js): real footage is free; at most one shot in three is drawn, so this is the most it costs.
  if (usesFootage(style)) {
    const scenes = Math.min(MAX_SCENES, Math.max(1, Math.round((Number(seconds) || 0) / FOOTAGE_SCENE_SECONDS)))
    const drawn = footageMaxDrawn(scenes)
    const minutes = videoCredits(seconds)
    const pictures = drawn * (longStills(seconds) ? stillPictureCredits(tier) : SCENE_IMAGE_CREDITS)
    return { total: minutes + pictures, minutes, animation: 0, pictures, character: 0, scenes, animated: 0, footage: true, drawn }
  }
  if (visualModeById(mode).animateEvery === 1 && (style ? usesFilm({ style, mode, look }) : !look)) {
    const scenes = filmShotCount(seconds, pace)
    const minutes = videoCredits(seconds)
    const motion = scenes * sceneAnimationCredits(filmLongestClip(seconds, pace))
    // A saved character already has its reference picture.
    const refs = Math.max(0, filmRefCount(seconds) - (character ? 1 : 0))
    const pictures = (scenes + refs) * FILM_PICTURE_CREDITS
    return { total: minutes + motion + pictures, minutes, animation: motion, pictures, character: 0, scenes, animated: scenes, film: true }
  }
  const scenes = sceneCount(seconds, pace, mode)
  const every = visualModeById(mode).animateEvery
  const animated = every > 0 ? Math.ceil(scenes / every) : 0
  const minutes = videoCredits(seconds)
  const motion = animated ? animated * sceneAnimationCredits(Number(seconds) / scenes) : 0
  // Every scene is a paid picture now, with or without a character (the same model and price). A still long video's
  // pictures cost what the plan charges for them (2 credits on Plus and Pro).
  const pictures = scenes * (longStills(seconds, mode) ? stillPictureCredits(tier) : SCENE_IMAGE_CREDITS)
  return { total: minutes + motion + pictures, minutes, animation: motion, pictures, character: 0, scenes, animated }
}

/** Fal USD per second of video. Audio rates apply only when the model has an audio toggle. */
export const VIDEO_USD_PER_SECOND = {
  'h3-max-turbo': 0.04, // 768p, the list price since 16 Nov 2026 (it was on offer before)
}

/** Scene clips are upscaled to 1080p (lib/clip-upscale.js): fal's price a second, for a clip that can run 0.7s long. */
export const UPSCALE_USD_PER_SECOND = 0.0072
const CLIP_OVERRUN_SECONDS = 0.7

/** Fal USD per image. FLUX.2 Pro is computed from megapixels in falUsdForImage. */
export const IMAGE_USD = {
  'nano-banana': 0.0398,
  'nano-banana-2': { '1K': 0.08, '2K': 0.12, '4K': 0.16 },
  // Billed by tokens; fal's own examples (Dec 2026), for an edit with two reference pictures, the dearer case.
  'nano-banana-2.1': { '1K': 0.044, '2K': 0.063, '4K': 0.138 },
  'z-image-turbo': 0.005,
  'nano-banana-pro': { '1K': 0.15, '2K': 0.15, '4K': 0.30 },
  'flux-2-pro': { firstMp: 0.03, extraMp: 0.015 },
  'flux-2-max': 0.07,
  // High quality at about 1536x864, with up to four reference images read as input.
  'gpt-image-2': 0.2,
  'seedream-4.5': 0.04,
  'seedream-5-lite': 0.035,
  'seedream-5-pro': { under1536: 0.0675, over1536: 0.135 },
}

export function creditsForUsd(usd) {
  const n = Number(usd)
  if (!Number.isFinite(n) || n <= 0) return 1
  return Math.max(1, Math.ceil(n / CREDIT_USD - 1e-9))
}

function durationSeconds(duration) {
  const n = parseFloat(String(duration ?? '').replace(/s$/i, ''))
  return Number.isFinite(n) && n > 0 ? n : 0
}

function normalizeRes(resolution) {
  const key = String(resolution || '').trim().toLowerCase()
  if (key === '4k' || key === '2160p') return '4k'
  if (key === '1080p' || key === '1080') return '1080p'
  if (key === '480p' || key === '480') return '480p'
  if (key === '720p' || key === '720') return '720p'
  return key
}

function pickRate(table, res, fallbackRes) {
  if (table == null) return 0
  if (typeof table === 'number') return table
  const key = normalizeRes(res)
  if (key && table[key] != null) return table[key]
  if (fallbackRes && table[fallbackRes] != null) return table[fallbackRes]
  if (table['720p'] != null) return table['720p']
  const first = Object.values(table)[0]
  return typeof first === 'number' ? first : 0
}

export function falUsdForVideo({ model, duration, resolution, generateAudio } = {}) {
  const id = String(model || '').trim()
  if (!isFalVideoModel(id)) return 0
  const seconds = clipDurationFor(id, durationSeconds(duration) || videoModelById(id)?.defaultDuration || 5)
  const res = normalizeRes(resolution)
  const rate = VIDEO_USD_PER_SECOND[id]
  const perSec = typeof rate === 'number' ? rate : pickRate(rate, res, '720p')
  return perSec * seconds
}

function megapixels(width, height) {
  const w = Number(width)
  const h = Number(height)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return 1
  return (w * h) / 1e6
}

function bananaRes(resolution) {
  const key = String(resolution || '').toUpperCase()
  if (key === '4K') return '4K'
  if (key === '2K') return '2K'
  return '1K'
}

export function falUsdForImage({ model, resolution, numImages, aspect, width, height } = {}) {
  const spec = imageModelById(model)
  const id = spec?.id || 'nano-banana-pro'
  const count = Math.max(1, Math.min(4, parseInt(numImages, 10) || 1))
  let unit = IMAGE_USD[id]
  if (id === 'nano-banana-pro' || id === 'nano-banana-2' || id === 'nano-banana-2.1') {
    unit = IMAGE_USD[id][bananaRes(resolution || spec.resolution)]
  } else if (id === 'flux-2-pro') {
    let w = Number(width)
    let h = Number(height)
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      const size = imageSizeForAspect(aspect, bananaRes(resolution) === '1K' && !resolution ? '1K' : (resolution || '1K'))
      w = size.image_size.width
      h = size.image_size.height
    }
    const mp = Math.max(1, megapixels(w, h))
    unit = IMAGE_USD[id].firstMp + Math.max(0, mp - 1) * IMAGE_USD[id].extraMp
  } else if (id === 'seedream-5-pro') {
    let w = Number(width)
    let h = Number(height)
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      const size = imageSizeForAspect(aspect, resolution || '2K')
      w = size.image_size.width
      h = size.image_size.height
    }
    const px = Math.max(1, w * h)
    unit = px > 1536 * 1536 ? IMAGE_USD[id].over1536 : IMAGE_USD[id].under1536
  } else if (typeof unit !== 'number') {
    unit = 0.15
  }
  return unit * count
}

export function creditCharge({
  kind,
  model,
  duration,
  resolution,
  generateAudio,
  numImages,
  aspect,
  width,
  height,
  scene = false,
  still = false,
  tier = '',
} = {}) {
  if (kind === 'video') {
    const clip = falUsdForVideo({ model, duration, resolution, generateAudio })
    const seconds = clipDurationFor(model, durationSeconds(duration) || videoModelById(model)?.defaultDuration || 5)
    const upscale = scene && clip ? UPSCALE_USD_PER_SECOND * (seconds + CLIP_OVERRUN_SECONDS) : 0
    return Math.max(ANIMATION_MIN_CREDITS, creditsForUsd(clip + upscale))
  }
  // Scene pricing is for a video's own scenes only: the two scene models at their
  // normal size. Any other model or a bigger size pays its usual price, so the
  // client's `scene` flag can't make premium images cheap.
  const sceneId = imageSpec(model)?.id
  // A scene picture at the size scenes are drawn at (2K for Nano Banana 2.1) is the plain size its price is for.
  const plainSize = !resolution || ['1K', SCENE_RESOLUTION].includes(String(resolution).toUpperCase())
  if (scene && plainSize && (sceneId === SCENE_IMAGE_MODEL || sceneId === SCENE_CHARACTER_MODEL)) {
    const count = Math.max(1, Math.min(4, parseInt(numImages, 10) || 1))
    // A picture for a still long-form video costs what the plan charges for those (2 credits on Plus and Pro).
    if (still) return count * stillPictureCredits(tier)
    return count * (sceneId === SCENE_IMAGE_MODEL ? SCENE_IMAGE_CREDITS : CHARACTER_SCENE_CREDITS)
  }
  if (scene && plainSize && sceneId === FILM_IMAGE_MODEL) return Math.max(1, Math.min(4, parseInt(numImages, 10) || 1)) * FILM_PICTURE_CREDITS
  return creditsForUsd(falUsdForImage({ model, resolution, numImages, aspect, width, height }))
}

/** True when a scene image can come out of the video's free allowance: never since scenes cost 4 credits each (2 Dec 2026). */
export function usesSceneAllowance({ scene, model, refs } = {}) {
  return !!scene && imageSpec(model)?.zimage === true && imageSpec(model)?.id === SCENE_IMAGE_MODEL && !(Array.isArray(refs) && refs.length)
}

export function creditsLimitForTier(tier) {
  const e = entitlementsFor(tier)
  const n = Number(e?.studio_credits_per_month)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Monthly credits for a user's plan (comped and legacy included; legacy gets Plus). */
export function creditsLimitForUser(user) {
  const granted = withCompedPlan(user)
  if (!planIsActive(granted)) return 0
  const { tier } = resolveUserPlan(granted)
  return creditsLimitForTier(tier) || ENTITLEMENTS.plus.studio_credits_per_month
}

export function studioCreditView(user, usage) {
  const granted = withCompedPlan(user)
  if (!planIsActive(granted)) {
    return {
      remaining: 0,
      used: 0,
      limit: 0,
      compact: 'No plan',
      longText: 'An active plan is required for Faceless Studio credits.',
    }
  }
  const { tier } = resolveUserPlan(granted)
  const limit = creditsLimitForTier(tier) || ENTITLEMENTS.plus.studio_credits_per_month
  const nested = usage && typeof usage === 'object'
    ? (usage.usage && typeof usage.usage === 'object' ? usage.usage : usage)
    : {}
  const fromUser = Number(granted?.studio_credits_used)
  const fromUsage = Number(nested.studio_credits_used)
  const used = Math.max(0, Math.floor(
    Number.isFinite(fromUsage) ? fromUsage : (Number.isFinite(fromUser) ? fromUser : 0),
  ))
  const carry = Math.max(0, Math.floor(Number(nested.credits_carry ?? granted?.credits_carry) || 0))
  const remaining = Math.max(0, limit + carry - used)
  const name = planDisplayName(tier)
  return {
    remaining,
    used,
    limit,
    carry,
    tier: normalizeTier(tier),
    compact: remaining + ' cr',
    longText: remaining + ' credits left' + (carry ? ' (' + carry + ' rolled over)' : '') + ' · about ' + Math.floor(remaining / VIDEO_CREDITS_PER_MINUTE) + ' min of video · ' + name,
  }
}
