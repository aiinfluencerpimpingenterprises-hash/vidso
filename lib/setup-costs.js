/** What a video costs at each quality and which plan covers it, for the channel setup. Pure (tested). */
import { VISUAL_MODES } from './visual-styles.js'
import { estimateVideoCredits } from './studio-credits.js'
import { ENTITLEMENTS } from './entitlements.js'

const QUALITY = {
  cheapest: 'AI pictures with smooth camera moves.',
  balanced: 'Every third scene is a moving AI clip.',
  cinematic: 'Every scene is a moving AI clip.',
}

/** Credits one video uses, the same estimate that is checked before a video starts. */
export const videoCost = ({ seconds = 600, mode = 'cheapest', pace = 'normal', character = false } = {}) =>
  estimateVideoCredits({ seconds, mode, pace, character }).total

/** Each quality with what a 10-minute video costs at it. */
export function qualityOptions({ pace = 'normal' } = {}) {
  return VISUAL_MODES.map((m) => ({ id: m.id, name: m.name, note: QUALITY[m.id] || m.note, credits: videoCost({ seconds: 600, mode: m.id, pace }) }))
}

/** The smallest plan that makes one video this long with its monthly credits. */
export function planForVideo({ seconds = 600, credits = 0 } = {}) {
  const tiers = ['plus', 'pro', 'studio']
  return tiers.find((t) => ENTITLEMENTS[t].max_video_length_seconds >= seconds && ENTITLEMENTS[t].studio_credits_per_month >= credits) || tiers[tiers.length - 1]
}
