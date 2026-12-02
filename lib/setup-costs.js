/** What a video costs at each quality and which plan covers it, for the channel setup. Pure (tested). */
import { VISUAL_MODES, visualModeById } from './visual-styles.js'
import { videoPlan } from './studio-flow.js'
import { estimateVideoCredits } from './studio-credits.js'
import { ENTITLEMENTS } from './entitlements.js'

const QUALITY = {
  cheapest: 'AI pictures with smooth camera moves.',
  balanced: 'Every third scene is a moving AI clip.',
  cinematic: 'Every scene is a moving AI clip.',
}

/** Credits one video uses, the same estimate that is checked before a video starts. */
export const videoCost = ({ seconds = 600, mode = 'cheapest', pace = 'normal', character = false, style = '', look = '' } = {}) =>
  estimateVideoCredits({ seconds, mode, pace, character, style, look }).total

/** Each quality with what a 10-minute video costs at it. */
export function qualityOptions({ pace = 'normal', style = '' } = {}) {
  return VISUAL_MODES.map((m) => ({ id: m.id, name: m.name, note: QUALITY[m.id] || m.note, credits: videoCost({ seconds: 600, mode: m.id, pace, style }) }))
}

/** A channel's Video choice. "Partly animated" isn't offered, only kept for channels set up that way. */
const VIDEO_KINDS = [
  { id: 'cheapest', name: 'Still', note: 'Pictures with smooth camera moves' },
  { id: 'balanced', name: 'Partly animated', note: 'Every third scene moves' },
  { id: 'cinematic', name: 'Animated', note: 'Every scene moves' },
]
export const videoKindOf = (mode) => VIDEO_KINDS.find((k) => k.id === visualModeById(mode).id)

/** The choices for one channel, with what a video this long costs and roughly how long it takes. */
export function videoKinds({ mode = 'cheapest', seconds = 600, pace = 'normal', character = false, style = '', look = '' } = {}) {
  const now = videoKindOf(mode).id
  return VIDEO_KINDS.filter((k) => k.id !== 'balanced' || now === 'balanced').map((k) => ({
    ...k,
    credits: videoCost({ seconds, mode: k.id, pace, character, style, look }),
    minutes: videoPlan({ seconds, pace, mode: k.id }).minutes,
  }))
}

/** The smallest plan that makes one video this long with its monthly credits. */
export function planForVideo({ seconds = 600, credits = 0 } = {}) {
  const tiers = ['plus', 'pro', 'studio', 'agency']
  return tiers.find((t) => ENTITLEMENTS[t].max_video_length_seconds >= seconds && ENTITLEMENTS[t].studio_credits_per_month >= credits) || tiers[tiers.length - 1]
}
