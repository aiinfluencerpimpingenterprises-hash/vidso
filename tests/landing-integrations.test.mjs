import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INTEGRATION_PROOF, mcpLandingUrl } from '../lib/landing-integrations.js'

test('landing MCP URL is the public TubeOps connector', () => {
  assert.equal(mcpLandingUrl(), 'https://www.tubeops.pro/mcp')
})

test('landing proof only ships Claude', () => {
  assert.ok(INTEGRATION_PROOF.claude.thumb.includes('claudemcpthumbnail.png'))
  assert.equal(INTEGRATION_PROOF.youtube, undefined)
})

test('the landing page offers one thing: no MCP, Shorts, stock footage or other tools on show', async () => {
  const { readFileSync } = await import('node:fs')
  const home = readFileSync(new URL('../home/index.html', import.meta.url), 'utf8')
  const shown = home.replace(/<!--[\s\S]*?-->/g, '').replace(/<section[^>]*\shidden[\s>][\s\S]*?<\/section>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script(?![^>]*ld\+json)[\s\S]*?<\/script>/g, '')
  assert.doesNotMatch(shown, /MCP|\/connect|Shorts|B-roll|[Ss]tock (clips|footage)|AI intro/)
  assert.match(shown, /id="pricingPlans"/)
})
