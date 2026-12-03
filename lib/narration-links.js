/**
 * Narration is kept for 7 days, in private storage with signed links that say when they end.
 * The finished video has its own sound, so it isn't affected: this is only about making changes to it.
 * Links without an end date (older narration, and the Supabase fallback) don't expire.
 */
import { voiceoverPlaylist } from './faceless-media-fallback.js'

/** Stop an hour early, so a render that starts in time also finishes in time. */
const MARGIN_MS = 60 * 60 * 1000

/** When a signed link stops working (ms since 1970), or 0 when it doesn't say. */
export function linkEndsAt(url) {
  let q
  try { q = new URL(String(url || '')).searchParams } catch (_) { return 0 }
  const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(q.get('X-Amz-Date') || '')
  const seconds = Number(q.get('X-Amz-Expires'))
  if (!m || !(seconds > 0)) return 0
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) + seconds * 1000
}

/** Until when a video's narration can be used (its first part to end), or 0 when it doesn't end. */
export function narrationEndsAt(media) {
  const ends = voiceoverPlaylist(media).concat(String(media?.voiceover_url || '')).map(linkEndsAt).filter(Boolean)
  return ends.length ? Math.min(...ends) - MARGIN_MS : 0
}

export function narrationEnded(media, now = Date.now()) {
  const at = narrationEndsAt(media)
  return at > 0 && now >= at
}

export const NARRATION_GONE = 'This video can’t be changed anymore, because its narration is only kept for 7 days. The finished video isn’t affected. To change it, make a new episode.'

/** "You can edit it until 8 Dec." / why it can't be edited / '' when there is no end. */
export function editNote(endsAt, now = Date.now()) {
  const at = Number(endsAt) || 0
  if (!at) return ''
  if (now >= at) return 'It can’t be edited anymore, because narration is only kept for 7 days.'
  const soon = at - now < 24 * 60 * 60 * 1000
  const when = new Date(at).toLocaleString(undefined, soon ? { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' })
  return `You can edit it until ${when}.`
}
