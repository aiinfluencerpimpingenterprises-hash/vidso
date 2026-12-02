import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  gateFullSubpath,
  gateHref,
  gateRestParam,
  isStudioGatePath,
  studioRouteFromReq,
} from '../lib/studio-gate.js'

/** Every gated path the client can ask for, and the subpath the gate must see. */
const GATED_PATHS = [
  '/api/usage',
  '/api/autoclip',
  '/api/media/concat',
  '/api/faceless/script',
  '/api/faceless/media',
  '/api/faceless/render',
  '/api/download/analyze',
]

test('gated requests never use more than one segment after /api/gate', () => {
  for (const path of GATED_PATHS) {
    const href = gateHref(path)
    const url = new URL('https://vidso.pro' + href)
    const segs = url.pathname.replace(/^\/api\/gate\/?/, '').split('/').filter(Boolean)
    assert.equal(
      segs.length,
      1,
      `${path} produced ${url.pathname}, which the gate function cannot match`,
    )
  }
})

test('the gate rebuilds the original subpath from what the client sent', () => {
  for (const path of GATED_PATHS) {
    const href = gateHref(path)
    const expected = path.replace(/^\/api\//, '')
    assert.equal(gateFullSubpath({ url: href }), expected, `round trip failed for ${path}`)
  }
})

test('media/concat reaches its handler instead of forwarding upstream', () => {
  // Regression: sent nested this 404d at Vercel and fell through to Railway,
  // which answered "Cannot POST /api/media/concat".
  const href = gateHref('/api/media/concat')
  assert.equal(href, '/api/gate/media?p=concat')
  assert.equal(gateFullSubpath({ url: href }), 'media/concat')
})

test('query strings survive alongside the rewritten path', () => {
  const href = gateHref('/api/faceless/media?limit=5')
  const url = new URL('https://vidso.pro' + href)
  assert.equal(url.pathname, '/api/gate/faceless')
  assert.equal(url.searchParams.get('p'), 'media')
  assert.equal(url.searchParams.get('limit'), '5')
  assert.equal(gateFullSubpath({ url: href }), 'faceless/media')
})

test('single segment paths are left exactly as they were', () => {
  assert.equal(gateHref('/api/usage'), '/api/gate/usage')
  assert.equal(gateHref('/api/autoclip'), '/api/gate/autoclip')
  assert.equal(gateFullSubpath({ url: '/api/gate/usage' }), 'usage')
})

test('a nested URL still resolves if Vercel ever delivers it whole', () => {
  assert.equal(gateFullSubpath({ url: '/api/gate/media/concat' }), 'media/concat')
  // Rewritten by vercel.json: path and ?p= describe the same request.
  assert.equal(gateFullSubpath({ url: '/api/gate/media/concat?p=concat' }), 'media/concat')
  assert.equal(gateRestParam({ url: '/api/gate/media?p=concat' }), 'concat')
  assert.equal(gateRestParam({ url: '/api/gate/usage' }), '')
})

test('subpath comes from query.path when Vercel omits the URL form', () => {
  assert.equal(gateFullSubpath({ query: { path: 'media', p: 'concat' } }), 'media/concat')
  assert.equal(gateFullSubpath({ query: { path: ['faceless'], p: 'script' } }), 'faceless/script')
})

test('studio routing is unchanged by the subpath merge', () => {
  const routed = studioRouteFromReq({
    url: '/api/gate/faceless-studio?p=projects%2Fabc%2Fjobs',
    query: {},
    headers: {},
  })
  assert.equal(isStudioGatePath(routed.subpath), true)
  assert.deepEqual(routed.segs, ['projects', 'abc', 'jobs'])

  const header = studioRouteFromReq({
    url: '/api/gate/faceless-studio?limit=40',
    headers: { 'x-vidso-studio': 'projects' },
  })
  assert.equal(header.subpath, 'faceless-studio')
  assert.deepEqual(header.segs, ['projects'])
})

test('media/concat stays on the one-segment gate path', () => {
  const href = gateHref('/api/media/concat?url=' + encodeURIComponent('https://cdn.example/a.mp3'))
  assert.equal(href.startsWith('/api/gate/media?'), true)
  assert.equal(gateFullSubpath({ url: href }), 'media/concat')
  assert.match(href, /url=https%3A%2F%2Fcdn\.example%2Fa\.mp3/)
})

test('quota rules still match the rebuilt subpaths', async () => {
  // The rules live in the gate handler; assert the strings they compare against.
  const script = gateFullSubpath({ url: gateHref('/api/faceless/script') })
  const render = gateFullSubpath({ url: gateHref('/api/faceless/render') })
  const analyze = gateFullSubpath({ url: gateHref('/api/download/analyze') })
  assert.equal(script, 'faceless/script')
  assert.equal(render, 'faceless/render')
  assert.equal(analyze, 'download/analyze')
})

test('the gate still imports duration helpers used by Generate Script', async () => {
  const { readFileSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const src = readFileSync(fileURLToPath(new URL('../lib/gate-run.js', import.meta.url)), 'utf8')
  assert.match(src, /durationFromBody/)
  assert.match(src, /generationKindFromSeconds/)
  assert.match(src, /from '\.\/quota\.js'/)
})


test('localhost sends paid steps through the live gate, so a video made there gets past the script', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../scripts/local-preview.mjs', import.meta.url), 'utf8')
  // Without it the page called Railway directly, which refuses paid work ("Please use TubeOps to do this").
  assert.match(src, /if \(cleanPath\(req\.url\)\.startsWith\('\/api\/gate\/'\)\) return liveGate\(req, res\)/)
  assert.match(src, /const LIVE = 'https:\/\/www\.tubeops\.pro'/)
  // Only the user's own sign-in and the request itself go along: no local secrets.
  assert.match(src, /for \(const k of \['authorization', 'content-type', 'x-vidso-path', 'accept'\]\)/)
  assert.doesNotMatch(src.slice(src.indexOf('async function liveGate'), src.indexOf('const server =')), /process\.env|FAL_KEY|SUPABASE/)
})

test('a video that stops part-way says why on the channel page, instead of its window just closing', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(src, /window\.fvAgentsState\?\.\(\)\?\.failed/)
  assert.match(src, /toast\(`The video stopped at \$\{step\}: \$\{why\}\. Open the Manager's chat and press Try again\.`, 12000\)/)
})

test('the channel page asks for topics that suit its look', async () => {
  const { readFileSync } = await import('node:fs')
  const page = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  assert.match(page, /style: p\.visualStyle \|\| ''/)
  const route = readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  assert.match(route, /style: String\(body\?\.style \|\| ''\)\.slice\(0, 40\)/)
})

test('the page draws each thumbnail in the video shape and its look', async () => {
  const { readFileSync } = await import('node:fs')
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(html, /const thumbAspect = \(fvState\.media\?\.aspect \|\| fvState\.aspect\) === '9:16' \? '9:16' : '16:9'/)
  assert.doesNotMatch(html.slice(html.indexOf('const thumbAspect'), html.indexOf('const thumbAspect') + 9000), /aspect: '16:9'/)
  assert.match(html, /planThumbnail\(\{.*look, aspect: thumbAspect \}\)/)
})
