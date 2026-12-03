/**
 * Writes a Short's narration at its exact length. Server-only: needs the fal key.
 * The prompt is built here from checked values, so a page can't ask it to write anything else.
 */
import { isShortLength } from './entitlements.js'
import { PACE_MAX, PACE_MIN, countSpokenWords, targetWordsFromSeconds } from './faceless-length.js'
import { shortScriptPrompt, shortWordRange } from './short-script.js'
import { callLlm } from './claude.js'

export const SHORT_MODEL = 'anthropic/claude-sonnet-4.5'
export const SHORT_FALLBACK_MODEL = 'google/gemini-2.5-flash-lite' // 2.5 Flash left fal (OpenRouter) in Dec 2026
const TIMEOUT_MS = 30000

/** The checked request, or an error message. */
export function shortRequest(body = {}) {
  const topic = String(body.topic || '').replace(/\s+/g, ' ').trim().slice(0, 500)
  const draft = String(body.draft || '').trim().slice(0, 4000)
  const seconds = Math.round(Number(body.seconds))
  if (!topic || !draft) return { error: 'A topic and a script are required.' }
  if (!isShortLength(seconds) || seconds < 10) return { error: 'This is only for videos of 10 to 90 seconds.' }
  // Whatever the page asks for, the words have to be ones a narrator can say in that time.
  const least = targetWordsFromSeconds(seconds, PACE_MIN)
  const most = targetWordsFromSeconds(seconds, PACE_MAX)
  const words = Math.min(most, Math.max(least, Math.round(Number(body.words)) || targetWordsFromSeconds(seconds)))
  const ratio = Math.min(1, Math.max(0.8, Number(body.min_ratio) || 0.9))
  return { topic, draft, seconds, ...shortWordRange(words, ratio), previous: String(body.previous || '').trim().slice(0, 4000) }
}

/** The spoken words only: no code block, label or quotes around them. */
export function cleanShort(text) {
  let t = String(text || '').trim().replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, '')
  t = t.replace(/^(?:\*\*)?(?:narration|script|voiceover)(?:\*\*)?:(?:\*\*)?\s*/i, '').replace(/\*\*/g, '').trim()
  if (/^["\u201c][^"\u201c\u201d]*["\u201d]$/.test(t)) t = t.slice(1, -1).trim()
  return t
}

export async function runShortAgent({ body, falKey, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('The Shorts writer is not configured on this deployment.')
  const ask = shortRequest(body)
  if (ask.error) throw Object.assign(new Error(ask.error), { status: 400 })
  const prompt = shortScriptPrompt(ask)
  let lastError = null
  for (const model of [SHORT_MODEL, SHORT_FALLBACK_MODEL]) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm', {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      const data = await res.json().catch(() => ({}))
      const text = cleanShort(data?.output)
      if (!res.ok || !text) throw new Error('The Shorts writer returned nothing')
      return { text, words: countSpokenWords(text), model }
    } catch (e) {
      lastError = e
    }
  }
  throw lastError
}
