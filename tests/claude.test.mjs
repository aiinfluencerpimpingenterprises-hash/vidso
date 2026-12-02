import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { callLlm, CLAUDE_MODELS } from '../lib/claude.js'

const FAL = 'https://fal.run/fal-ai/any-llm'
const ask = (body) => ({ method: 'POST', headers: { Authorization: 'Key k', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** A fake fetch: fal answers { output }, Anthropic answers as a stream of events. */
function world({ text = 'Hello there', stop = 'end_turn', status = 200 } = {}) {
  const calls = []
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    const body = init.body ? JSON.parse(init.body) : {}
    calls.push({ url: u, body, headers: init.headers })
    if (u.startsWith('https://fal.run/')) return new Response(JSON.stringify({ output: 'from fal' }), { status: 200 })
    if (status !== 200) return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'nope' } }), { status, headers: { 'content-type': 'application/json' } })
    const ev = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`
    const sse = [
      ev('message_start', { message: { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 0 } } }),
      ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
      ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
      ev('content_block_stop', { index: 0 }),
      ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 3 } }),
      ev('message_stop', {}),
    ].join('')
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }
  return { calls, fetchImpl }
}

test('without our Anthropic key, every call goes to fal as before', async () => {
  const w = world()
  const res = await callLlm(w.fetchImpl, FAL, ask({ model: 'anthropic/claude-sonnet-4.5', prompt: 'hi' }), { apiKey: '' })
  assert.equal((await res.json()).output, 'from fal')
  assert.equal(w.calls[0].url, FAL)
})

test('with our key, Claude goes to Anthropic (Sonnet 5.5, as 4.5 retired) and answers like fal did', async () => {
  const w = world({ text: '{"ok":true}' })
  const res = await callLlm(w.fetchImpl, FAL + '/vision', ask({ model: 'anthropic/claude-sonnet-4.5', prompt: 'Plan it', image_urls: ['https://x/a.jpg'] }), { apiKey: 'test-key' })
  assert.equal(res.ok, true)
  assert.equal((await res.json()).output, '{"ok":true}')
  assert.equal(w.calls.length, 1)
  assert.match(w.calls[0].url, /^https:\/\/api\.anthropic\.com\/v1\/messages/)
  assert.equal(w.calls[0].body.model, 'claude-sonnet-5-5')
  assert.deepEqual(w.calls[0].body.messages[0].content, [{ type: 'image', source: { type: 'url', url: 'https://x/a.jpg' } }, { type: 'text', text: 'Plan it' }])
  assert.equal(CLAUDE_MODELS['anthropic/claude-haiku-5.5'], 'claude-haiku-5-5')
})

test('Gemini stays on fal even with our key', async () => {
  const w = world()
  const res = await callLlm(w.fetchImpl, FAL, ask({ model: 'google/gemini-2.5-flash', prompt: 'hi' }), { apiKey: 'test-key' })
  assert.equal((await res.json()).output, 'from fal')
})

test('a refusal or an error is a failed reply, so the caller tries its next model', async () => {
  const refused = await callLlm(world({ stop: 'refusal', text: '' }).fetchImpl, FAL, ask({ model: 'anthropic/claude-sonnet-4.5', prompt: 'x' }), { apiKey: 'test-key' })
  assert.equal(refused.ok, false)
  const bad = await callLlm(world({ status: 400 }).fetchImpl, FAL, ask({ model: 'anthropic/claude-haiku-5.5', prompt: 'x' }), { apiKey: 'test-key' })
  assert.equal(bad.ok, false)
  assert.equal(bad.status, 400)
})

test('every any-llm call goes through callLlm, and the browser never loads the Anthropic package', () => {
  for (const f of readdirSync(new URL('../lib/', import.meta.url)).filter((x) => x.endsWith('.js'))) {
    const src = readFileSync(new URL('../lib/' + f, import.meta.url), 'utf8')
    assert.doesNotMatch(src, /(?<!callLlm\()fetchImpl\('https:\/\/fal\.run\/fal-ai\/any-llm/, f)
    if (f !== 'claude.js') assert.doesNotMatch(src, /@anthropic-ai\/sdk/, f)
  }
  assert.doesNotMatch(readFileSync(new URL('../lib/claude.js', import.meta.url), 'utf8'), /^import .*@anthropic-ai\/sdk/m)
})
