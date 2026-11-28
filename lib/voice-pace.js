/**
 * How fast each narrator really reads, learned from the narrations it records.
 *
 * Scripts are sized in words for a length in seconds, so the words-per-minute
 * used decides how long the video comes out. A fixed guess drifts: ElevenLabs
 * voices read anywhere from ~145 to ~185 wpm depending on the voice and its
 * speed setting. After every narration we know the true pace (script words ÷
 * narration minutes), so the next script for that voice is sized with it.
 *
 * Pure helpers plus a tiny localStorage store (per browser, per voice).
 */
import { WORDS_PER_MINUTE, PACE_MIN, PACE_MAX, cleanPace } from './faceless-length.js'

export { cleanPace }
const STORE_KEY = 'tubeops_voice_pace'
/** Ignore tiny narrations: a few seconds of audio can't tell the pace. */
const MIN_WORDS = 40
const MIN_SECONDS = 15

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
export function recordPace(store, voiceId, words, seconds) {
  const id = String(voiceId || '').trim()
  const wpm = measuredPace(words, seconds)
  const next = { ...(store && typeof store === 'object' ? store : {}) }
  if (!id || !wpm) return next
  const had = next[id]
  const avg = had && Number(had.wpm) > 0 ? had.wpm * 0.5 + wpm * 0.5 : wpm
  next[id] = { wpm: Math.round(clampPace(avg) * 10) / 10, n: (Number(had?.n) || 0) + 1 }
  return next
}

/** The pace to size the next script with: this voice's measured pace, else the default. */
export function paceFor(store, voiceId) {
  const had = store && typeof store === 'object' ? store[String(voiceId || '').trim()] : null
  const wpm = Number(had?.wpm)
  return wpm > 0 ? Math.round(clampPace(wpm)) : WORDS_PER_MINUTE
}

// ── browser store ──────────────────────────────────────────────────────────
export function loadPaceStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {} } catch (_) { return {} }
}
export function savePaceStore(store) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(store || {})) } catch (_) {}
}
/** Remember a finished narration's pace for its voice. Returns the measured wpm (0 when ignored). */
export function learnPace(voiceId, words, seconds) {
  const wpm = measuredPace(words, seconds)
  if (wpm && voiceId) savePaceStore(recordPace(loadPaceStore(), voiceId, words, seconds))
  return wpm
}
/** The pace to size this voice's next script with. */
export function voicePace(voiceId) {
  return paceFor(loadPaceStore(), voiceId)
}
