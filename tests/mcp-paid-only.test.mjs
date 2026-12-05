import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

process.env.VIDSO_MCP_ARCHIVED = '0'
const { default: handler } = await import('../api/youtube/[...path].js')
const { TUBEOPS_OPEN_TOOLS, TUBEOPS_PLAN_NEEDED, tubeopsMcpTools } = await import('../lib/tubeops-mcp.js')

/** One JSON-RPC call to /mcp as an account whose plan is `plan_status`. */
async function mcp(t, body, plan_status) {
  const real = globalThis.fetch
  globalThis.fetch = async (url) => {
    if (String(url).endsWith('/api/user/me')) return new Response(JSON.stringify({ id: 'u-free', email: 'free@example.test', plan_status }), { status: 200 })
    throw new Error('no other calls expected: ' + url)
  }
  t.after(() => { globalThis.fetch = real })
  const raw = Buffer.from(JSON.stringify(body))
  const req = {
    method: 'POST', url: '/mcp', body,
    headers: { host: 'www.tubeops.pro', 'x-forwarded-proto': 'https', 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer user-session-token' },
    query: {},
    async *[Symbol.asyncIterator]() { yield raw },
  }
  const res = { statusCode: 200, headers: {}, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v }, getHeader(k) { return this.headers[k.toLowerCase()] }, end(b) { this.body = b || '' } }
  await handler(req, res)
  // Streamable HTTP answers as one server-sent event.
  const data = String(res.body).split('\n').find((l) => l.startsWith('data: '))
  return { status: res.statusCode, json: JSON.parse(data ? data.slice(6) : res.body || 'null') }
}

test('no connector tool works without a paid plan', () => {
  assert.equal(TUBEOPS_OPEN_TOOLS.size, 0)
  assert.ok(tubeopsMcpTools().length >= 20)
})

test('an account without a paid plan is told to pick one, even for looking around', async (t) => {
  for (const name of ['list_channels', 'tubeops_account', 'start_video']) {
    const r = await mcp(t, { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: {} } }, 'inactive')
    assert.equal(r.status, 200, name)
    assert.equal(r.json.result.isError, true, name)
    assert.equal(r.json.result.content[0].text, TUBEOPS_PLAN_NEEDED, name)
  }
})

test('the app has an MCP item in the nav bar and an MCP page behind the paywall', () => {
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  const nav = html.match(/<nav class="topnav-primary"[\s\S]*?<\/nav>/)[0]
  assert.match(nav, /<button type="button" class="topnav-item nav-mcp-pill" id="nav-mcp" data-panel="mcp" onclick="switchPanel\('mcp',this\)"[^>]*>[\s\S]*?MCP<span class="nav-mcp-badge">New<\/span><\/button>/)
  // "Agent", left of MCP, goes back to making videos (the main page).
  assert.match(nav, /id="nav-agent" data-panel="create" onclick="fvOpenHome\(\)">Home<\/button>[\s\S]*id="nav-mcp"/)
  assert.match(html, /<aside class="nav-drawer"[\s\S]*data-panel="mcp"[\s\S]*<\/aside>/)
  assert.match(html, /id="nav-avatar-menu"[\s\S]*?class="menu-mcp" onclick="fvOpenHome\(\)">Home<\/button>\s*<button[^>]*class="menu-mcp" onclick="switchPanel\('mcp', null\)">MCP</) // phones
  assert.match(html, /id="panel-mcp"[\s\S]*https:\/\/www\.tubeops\.pro\/mcp/)
  // Every page but the start page sends an account without a plan to the paywall; MCP is not an exception.
  assert.match(html, /if \(paywallOn\(\) && currentUser && !hasActivePlan\(\) && !introPending\(\) && !tourOpen && !obOpen && !opts\.allowLocked && id !== 'create'\) \{\n\s*openPaywall\(\{ force: true \}\)/)
  assert.match(html, /mcp:'\/connectors'/)
  assert.doesNotMatch(html, /id === 'mcp'[^\n]*return DEFAULT_PANEL/)
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  assert.ok(vercel.rewrites.some((r) => r.source === '/connectors' && r.destination === '/dashboard/index.html'))
  assert.equal(vercel.redirects.find((r) => r.source === '/connectors'), undefined)
})
