/**
 * How fast each narrator really reads, learned from the narrations it records.
 *
 * Scripts are sized in words for a length in seconds, so the words-per-minute
 * used decides how long the video comes out. A fixed guess drifts: ElevenLabs
 * voices read anywhere from ~145 to ~185 wpm depending on the voice and its
 * speed setting. After every narration we know the true pace (script words ÷
 * narration minutes), so the next script for that voice is sized with it.
 *
 * A slower voice setting reads slower, so each speed keeps its own pace; until one
 * is known, the usual pace is scaled by the speed.
 *
 * Pure helpers plus a tiny localStorage store (per browser, per voice).
 */
import { PACE_MIN, PACE_MAX, cleanPace } from './faceless-length.js'

export { cleanPace }
const STORE_KEY = 'tubeops_voice_pace'
/** Ignore tiny narrations: a few seconds of audio can't tell the pace. */
const MIN_WORDS = 40
const MIN_SECONDS = 15

/**
 * Railway records narration at normal speed whatever speed we send (src/routes/faceless.js in the
 * backend), so scripts must be sized for normal speed too, or they come out short and are recorded
 * twice. Turn this on only when the live backend uses the speed it is sent.
 */
export const RAILWAY_USES_SPEED = false

/** Speed 1 (or not given) uses the voice's own key, as before. */
const cleanSpeed = (v, on = RAILWAY_USES_SPEED) => { if (!on) return 1; const n = Number(v); return Number.isFinite(n) && n >= 0.7 && n <= 1.2 ? Math.round(n * 100) / 100 : 1 }
const paceKey = (voiceId, speed, on) => { const id = String(voiceId || '').trim(); const s = cleanSpeed(speed, on); return id && s !== 1 ? id + '@' + s : id }

/**
 * What a narrator we haven't heard yet is sized for. Finished videos read at 153 and 166 words a minute:
 * this keeps both close to the picked length, and neither short enough to be recorded again.
 */
export const STARTING_PACE = 158

const clampPace = (n) => Math.min(PACE_MAX, Math.max(PACE_MIN, n))

/** Words per minute of one narration, or 0 when it is too short or doesn't add up. */
export function measuredPace(words, seconds) {
  const w = Number(words)
  const s = Number(seconds)
  if (!(w >= MIN_WORDS) || !(s >= MIN_SECONDS)) return 0
  const wpm = w / (s / 60)
  // Way outside what a narrator can do means the audio or the count is off (a part missing, music only).
  if (wpm < 80 || wpm > 260) return 0
  return wpm
}

/** Add one narration to the store: a running average that leans on the newest (half weight). */
export function recordPace(store, voiceId, words, seconds, speed, on) {
  const id = paceKey(voiceId, speed, on)
  const wpm = measuredPace(words, seconds)
  const next = { ...(store && typeof store === 'object' ? store : {}) }
  if (!id || !wpm) return next
  const had = next[id]
  const avg = had && Number(had.wpm) > 0 ? had.wpm * 0.5 + wpm * 0.5 : wpm
  next[id] = { wpm: Math.round(clampPace(avg) * 10) / 10, n: (Number(had?.n) || 0) + 1 }
  return next
}

/** The pace to size the next script with: this voice's measured pace, else the default. */
export function paceFor(store, voiceId, speed, on) {
  const all = store && typeof store === 'object' ? store : {}
  const wpm = Number(all[paceKey(voiceId, speed, on)]?.wpm)
  if (wpm > 0) return Math.round(clampPace(wpm))
  const usual = Number(all[paceKey(voiceId)]?.wpm)
  return Math.round(clampPace((usual > 0 ? usual : STARTING_PACE) * cleanSpeed(speed, on)))
}

// ── browser store ──────────────────────────────────────────────────────────
export function loadPaceStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {} } catch (_) { return {} }
}
export function savePaceStore(store) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store || {})) } catch (_) {}
}
/** Remember a finished narration's pace for its voice. Returns the measured wpm (0 when ignored). */
export function learnPace(voiceId, words, seconds, speed) {
  const wpm = measuredPace(words, seconds)
  if (wpm && voiceId) savePaceStore(recordPace(loadPaceStore(), voiceId, words, seconds, speed))
  return wpm
}
/** The pace to size this voice's next script with. */
export function voicePace(voiceId, speed) {
  return paceFor(loadPaceStore(), voiceId, speed)
}
