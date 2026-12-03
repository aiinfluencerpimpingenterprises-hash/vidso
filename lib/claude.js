/**
 * Our language-model calls, sent the way fal's any-llm takes them ({ model, prompt, image_urls }).
 *
 * The Claude ones go straight to Anthropic with our own key (ANTHROPIC_API_KEY) when it is set: the user's call,
 * 3 Dec 2026, so they stop being billed through fal. Without the key, and for every other model (Gemini), the
 * request goes to fal as before. Claude Sonnet 4.5 retired on 30 Nov 2026, so on Anthropic it is Sonnet 5.5.
 *
 * This file is also loaded in the browser (through the agent files), so the Anthropic package is only loaded
 * on the server, when a call really goes to Anthropic.
 */

/** fal's names for the Claude models we use, and Anthropic's own. */
export const CLAUDE_MODELS = {
  'anthropic/claude-sonnet-4.5': 'claude-sonnet-5-5',
  'anthropic/claude-sonnet-5.5': 'claude-sonnet-5-5',
  'anthropic/claude-haiku-5.5': 'claude-haiku-5-5',
}

/** Our Anthropic key on the server ('' in the browser or when it isn't set). */
export function anthropicKey() {
  try {
    return (typeof process !== 'undefined' && String(process.env?.ANTHROPIC_API_KEY || '').trim()) || ''
  } catch (_) {
    return ''
  }
}

const MAX_TOKENS = 32000

/** A reply shaped like fal's: { ok, status, json() → { output } or { error } }. */
const reply = (ok, status, body) => ({ ok, status, json: async () => body })

/** A picture for Claude: a link, or a picture sent inline (a data: address, for sites Anthropic can't fetch). */
export function imageBlock(url) {
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(url))
  return m ? { type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } } : { type: 'image', source: { type: 'url', url } }
}

async function askAnthropic({ model, prompt, images, signal, apiKey, fetchImpl }) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic({ apiKey, maxRetries: 1, ...(fetchImpl && fetchImpl !== globalThis.fetch ? { fetch: fetchImpl } : {}) })
  const content = [
    ...images.map(imageBlock),
    { type: 'text', text: prompt },
  ]
  try {
    const message = await client.messages
      .stream({ model, max_tokens: MAX_TOKENS, messages: [{ role: 'user', content }] }, signal ? { signal } : undefined)
      .finalMessage()
    // A declined request has no answer: the caller tries its next model.
    if (message.stop_reason === 'refusal') return reply(false, 200, { error: 'The model declined this request' })
    const output = message.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim()
    return output ? reply(true, 200, { output }) : reply(false, 200, { error: 'The model returned nothing' })
  } catch (e) {
    if (e instanceof Anthropic.APIError) return reply(false, Number(e.status) || 502, { error: e.message })
    return reply(false, 502, { error: e?.message || 'Could not reach Anthropic' })
  }
}

/**
 * Use in place of fetchImpl(url, init) for an any-llm call. Claude models go to Anthropic when our key is set;
 * everything else goes to fal unchanged.
 */
export async function callLlm(fetchImpl, url, init = {}, { apiKey = anthropicKey() } = {}) {
  let body = {}
  try { body = JSON.parse(init.body || '{}') } catch (_) {}
  const model = CLAUDE_MODELS[String(body.model || '')]
  if (!apiKey || !model || !/fal-ai\/any-llm/.test(String(url))) return fetchImpl(url, init)
  return askAnthropic({
    model,
    prompt: String(body.prompt || ''),
    images: Array.isArray(body.image_urls) ? body.image_urls.filter((u) => typeof u === 'string' && u) : [],
    signal: init.signal,
    apiKey,
    fetchImpl,
  })
}
