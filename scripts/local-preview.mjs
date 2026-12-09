/** Local static preview with the same pretty routes Vercel uses. */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.PORT || 8765)
const HOST = process.env.HOST || '127.0.0.1'

const REWRITES = new Map([
  ['/', '/home/index.html'],
  ['/login', '/auth.html'],
  ['/signup', '/auth.html'],
  ['/preview', '/dashboard/index.html'],
  ['/ui', '/dashboard/index.html'],
  ['/dashboard', '/dashboard/index.html'],
  ['/agents', '/dashboard/index.html'],
  ['/studio', '/dashboard/index.html'],
  ['/edit', '/dashboard/index.html'],
  ['/brand', '/dashboard/index.html'],
  ['/channels', '/dashboard/index.html'],
  ['/series', '/dashboard/index.html'],
  ['/research', '/dashboard/index.html'],
  ['/connect', '/connect/index.html'],
  ['/create', '/dashboard/index.html'],
  ['/video-generation', '/dashboard/index.html'],
  ['/image-generation', '/dashboard/index.html'],
  ['/files', '/dashboard/index.html'],
  ['/connectors', '/dashboard/index.html'],
  ['/clipping', '/dashboard/index.html'],
  ['/ranking', '/dashboard/index.html'],
  ['/captions', '/dashboard/index.html'],
  ['/voiceover', '/dashboard/index.html'],
  ['/editor', '/dashboard/index.html'],
  ['/reframe', '/dashboard/index.html'],
  ['/downloader', '/dashboard/index.html'],
  ['/commentary', '/dashboard/index.html'],
  ['/tools', '/dashboard/index.html'],
  ['/overview', '/dashboard/index.html'],
  ['/faceless-studio', '/dashboard/index.html'],
  ['/youtube', '/dashboard/index.html'],
  ['/connections', '/dashboard/index.html'],
  ['/home', '/home/index.html'],
  ['/pricing', '/home/index.html'],
])

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
}

function cleanPath(urlPath) {
  return decodeURIComponent(String(urlPath || '/').split('?')[0]).replace(/\/+$/, '') || '/'
}

function resolveRel(urlPath) {
  const clean = cleanPath(urlPath)
  if (REWRITES.has(clean)) return REWRITES.get(clean)
  if (clean.startsWith('/faceless-studio/')) return '/dashboard/index.html'
  return clean
}

function safeFile(rel) {
  const abs = path.normalize(path.join(ROOT, rel))
  if (!abs.startsWith(ROOT + path.sep) && abs !== ROOT) return null
  return abs
}

// Local only: open the app without signing in by switching on the dashboard's built-in
// UI preview mode (the same flag /preview sets). A real session still wins when you
// are signed in. Set LOCAL_AUTH=1 to get the normal login gate back.
const NO_AUTH = process.env.LOCAL_AUTH !== '1'
const NO_AUTH_TAG = "<script>try{localStorage.getItem('clipzo_token')||localStorage.setItem('vidso_ui_preview','1')}catch(e){}</script>"

// Local only: media made here but not on Cloudflare yet. MEDIA_DIR is laid out like the bucket (site/vid/x.mp4);
// pages that link to a file in it get this copy instead.
const MEDIA_DIR = process.env.MEDIA_DIR ? path.resolve(process.env.MEDIA_DIR) : ''
const MEDIA_ORIGIN = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/media-origin.json'), 'utf8')).origin
function withLocalMedia(html) {
  if (!MEDIA_DIR || !fs.existsSync(MEDIA_DIR)) return html
  for (const f of fs.readdirSync(MEDIA_DIR, { recursive: true })) {
    if (/\.(mp4|jpg)$/.test(f)) html = html.replaceAll(`${MEDIA_ORIGIN}/${f}`, `/__media/${f}`)
  }
  return html
}

function withNoAuth(file, data) {
  if (path.extname(file) === '.html') data = Buffer.from(withLocalMedia(data.toString('utf8')))
  if (!NO_AUTH || path.extname(file) !== '.html') return data
  const html = data.toString('utf8')
  const at = html.search(/<head[^>]*>/i)
  if (at < 0) return NO_AUTH_TAG + html
  const end = html.indexOf('>', at) + 1
  return html.slice(0, end) + NO_AUTH_TAG + html.slice(end)
}

// Local only: answer the Manager and Title agent routes so localhost behaves like the
// live app. The fal key comes from FAL_KEY or the git-ignored .env.local.
// Keys .env.local may hold, so localhost works as the live site does: Anthropic for the Claude calls, and
// the free footage keys (Openverse, DVIDS, Pixabay) for documentary searches.
try {
  const env = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8')
  for (const name of ['ANTHROPIC_API_KEY', 'OPENVERSE_CLIENT_ID', 'OPENVERSE_CLIENT_SECRET', 'DVIDS_API_KEY', 'PIXABAY_API_KEY', 'YOUTUBE_API_KEY']) {
    if (process.env[name]) continue
    const m = env.match(new RegExp('^' + name + '=(.*)$', 'm'))
    if (m) process.env[name] = m[1].trim().replace(/^"|"$/g, '')
  }
} catch (_) {}
function localFalKey() {
  if (process.env.FAL_KEY) return process.env.FAL_KEY.trim()
  try {
    const m = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8').match(/^FAL_KEY=(.*)$/m)
    return m ? m[1].trim().replace(/^"|"$/g, '') : ''
  } catch (_) { return '' }
}
function readBody(req) {
  return new Promise((resolve) => {
    let raw = ''
    req.on('data', (c) => { raw += c; if (raw.length > 200000) req.destroy() })
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')) } catch (_) { resolve({}) } })
  })
}
async function localAgentRoute(req, res, sub) {
  const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)) }
  const falKey = localFalKey()
  if (!falKey) return json(501, { error: 'Set FAL_KEY or add it to .env.local to use the agents locally.' })
  const body = await readBody(req)
  try {
    if (sub === 'manager') {
      const { runManagerAgent } = await import('../lib/manager-agent.js')
      const out = await runManagerAgent({
        message: String(body.message || '').slice(0, 1000),
        context: body.context && typeof body.context === 'object' ? body.context : {},
        history: Array.isArray(body.history) ? body.history.slice(-8) : [],
        captionStyles: Array.isArray(body.caption_styles) ? body.caption_styles.slice(0, 12) : [],
        falKey,
      })
      return json(200, out)
    }
    if (sub === 'documentary') {
      // Pexels clips come from the live site's gate with the user's own sign-in, as they would live.
      const { brokenLinks, resolveAlt, runDocumentaryFind } = await import('../lib/documentary.js')
      if (body.resolve) return json(200, { url: await resolveAlt(body.resolve).catch(() => '') })
      if (Array.isArray(body.check)) return json(200, { bad: await brokenLinks(body.check).catch(() => []) })
      const aspect = body.aspect === '9:16' ? '9:16' : '16:9'
      const pexels = async (query) => {
        try {
          const r = await fetch(LIVE + '/api/gate/faceless/broll/search', { method: 'POST', headers: { authorization: req.headers.authorization || '', 'content-type': 'application/json' }, body: JSON.stringify({ query, aspect, per_page: 6 }) })
          return r.ok ? (await r.json()).clips || [] : []
        } catch (_) { return [] }
      }
      return json(200, { shots: await runDocumentaryFind({ shots: body.shots, topic: body.topic, aspect, used: body.used, falKey, pexels }) })
    }
    if (sub === 'scenes' || sub === 'compose') {
      const { runCompose, runJoinTool, runScenePlanner } = await import('../lib/scene-agent.js')
      // Joining clips (fit, trim, join, frames) goes to fal's tools, as on the live site.
      if (sub === 'compose' && body.op && body.op !== 'stills') {
        try { return json(200, await runJoinTool({ op: body.op, id: body.id, body, falKey })) } catch (e) { return json(e.terminal ? 422 : 502, { error: e.message || 'Join failed' }) }
      }
      if (sub === 'compose') {
        // Like the live route: a join fal says failed is 422, so the app stops and says so instead of asking forever.
        try { return json(200, await runCompose({ segments: body.segments, id: body.id, ms: body.ms, falKey })) } catch (e) {
          console.error('[local] joining stills failed:', e?.message || e, (body.segments || []).map((x) => x?.url).filter(Boolean).slice(0, 60).join(' '))
          return json(e.terminal ? 422 : 502, { error: e.message || 'Join failed' })
        }
      }
      return json(200, { scenes: await runScenePlanner({ scenes: body.scenes, topic: body.topic, styleName: body.style, character: body.character, stock: body.stock === true, falKey }) })
    }
    if (sub === 'thumbnail') {
      const { runThumbnailDirector, runThumbnailJudge } = await import('../lib/thumbnail-agent.js')
      if (Array.isArray(body.images)) return json(200, await runThumbnailJudge({ images: body.images, title: body.title, text: body.text, texts: body.texts, falKey }))
      return json(200, await runThumbnailDirector({ title: body.title, topic: body.topic, hook: body.hook, artStyle: body.art_style, recipeKey: body.recipe, avoid: body.avoid, note: body.note, count: body.count, look: body.look, aspect: body.aspect, falKey }))
    }
    if (sub === 'channel') {
      const { runChannelAgent } = await import('../lib/channel-agent.js')
      return json(200, await runChannelAgent({ genre: body.genre, about: body.about, niche: body.niche, reference: body.reference, avoid: body.avoid, style: body.style, falKey }))
    }
    if (sub === 'reference') {
      const { runReferenceAgent } = await import('../lib/reference-agent.js')
      try { return json(200, await runReferenceAgent({ url: body.url, falKey })) } catch (e) { return json(400, { error: e.message || 'Could not read that channel' }) }
    }
    if (sub === 'analyze') {
      const { runVideoAnalysis } = await import('../lib/video-analysis.js')
      try { return json(200, await runVideoAnalysis({ url: body.url, transcript: body.transcript || '', hint: body.hint || {}, falKey })) } catch (e) { return json(502, { error: e.message || 'Could not analyze that video' }) }
    }
    if (sub === 'look') {
      const { runLookMatch } = await import('../lib/look-match.js')
      try { return json(200, await runLookMatch({ url: body.url, title: body.title, falKey })) } catch (e) { return json(502, { error: e.message || 'Could not read that look' }) }
    }
    if (sub === 'retention') {
      const { runRetentionReview } = await import('../lib/retention-check.js')
      try { return json(200, await runRetentionReview({ title: body.title, sections: body.sections, falKey })) } catch (e) { return json(502, { error: e.message || 'Review failed' }) }
    }
    if (sub === 'ideas') {
      const { dailyIdeas } = await import('../lib/ideas-agent.js')
      const { findOutliers, normalizeQuery } = await import('../lib/outliers.js')
      const { niche } = normalizeQuery({ niche: String(body.niche || '') })
      if (niche === 'all') return json(400, { error: 'Pick a niche first.' })
      try {
        return json(200, await dailyIdeas({ niche, about: String(body.about || '').slice(0, 300), channel: String(body.channel || '').slice(0, 80), avoid: Array.isArray(body.avoid) ? body.avoid.slice(0, 20) : [], falKey, loadOutliers: findOutliers }))
      } catch (e) { return json(502, { error: e.message || 'Could not make ideas' }) }
    }
    if (sub === 'publish') {
      const { runPublishAgent } = await import('../lib/publish-agent.js')
      const out = await runPublishAgent({ title: body.title, topic: body.topic, script: String(body.script || '').slice(0, 6000), niche: body.niche, falKey })
      return json(200, out)
    }
    const { runTitleAgent } = await import('../lib/title-agent.js')
    const out = await runTitleAgent({ topic: body.topic, hook: body.hook, script: String(body.script || '').slice(0, 6000), scriptTitle: body.script_title, thumbnailText: body.thumbnail_text, falKey })
    return json(200, out)
  } catch (e) {
    console.error('[local] agent route failed:', e?.message || e)
    return json(502, { error: e.message || 'Agent failed' })
  }
}

// Local only: image and video generation straight through fal (no credits, no login),
// so thumbnails and AI scenes work on localhost. The live app uses /api/generate/*.
async function localGenerate(req, res, sub) {
  const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)) }
  const falKey = localFalKey()
  if (!falKey) return json(501, { error: 'Set FAL_KEY or add it to .env.local to generate locally.' })
  const body = await readBody(req)
  if (sub === 'image-save') return json(200, { items: [{ storage_url: body.url, url: body.url }] })
  try {
    const video = body.kind === 'video' || body.mode === 'video'
    let built
    if (video) {
      const { falVideoInput } = await import('../lib/fal-video.js')
      built = falVideoInput(body.model, body.prompt, { aspect: body.aspect_ratio || body.aspect, duration: body.duration, resolution: String(body.resolution || '').toLowerCase(), generate_audio: body.generate_audio === true, image_urls: Array.isArray(body.image_urls) ? body.image_urls : (body.image_url ? [body.image_url] : []) })
    } else {
      const { falImageInput, imageModelById, SCENE_IMAGE_MODEL, SCENE_RESOLUTION } = await import('../lib/fal-image.js')
      // Like the live route: a video's scene is drawn at the scene size, whatever the page asks for.
      const scene = body.scene === true && imageModelById(body.model)?.id === SCENE_IMAGE_MODEL ? imageModelById(body.model) : null
      const size = scene ? (scene.zimage ? 'HD' : SCENE_RESOLUTION) : ''
      built = falImageInput(body.model, body.prompt, { aspect: body.aspect_ratio || body.aspect, num_images: body.num_images, resolution: size || body.resolution || body.quality, image_urls: body.image_urls })
    }
    const r = await fetch('https://fal.run/' + built.endpoint, { method: 'POST', headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' }, body: JSON.stringify(built.input) })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) return json(502, { error: data?.detail?.[0]?.msg || data?.detail || data?.error || 'Generation failed' })
    const urls = video ? [data.video?.url || data.video_url].filter(Boolean) : (data.images || []).map((x) => x.url).filter(Boolean)
    if (!urls.length) return json(502, { error: 'Nothing came back' })
    return json(200, { urls, kind: video ? 'video' : 'image', model: body.model })
  } catch (e) {
    console.error('[local] generate failed:', e?.message || e)
    return json(400, { error: e.message || 'Generation failed' })
  }
}

// Local only: the Research page's outliers, straight from the public feeds (no login).
/** "Let agent choose" ranking (lib/topic-research.js), as the live route serves it. */
async function localNiches(req, res) {
  const { NICHE_TYPES, rankNiches } = await import('../lib/topic-research.js')
  const type = String(new URL(req.url, 'http://localhost').searchParams.get('type') || '').toLowerCase()
  res.writeHead(NICHE_TYPES.includes(type) ? 200 : 400, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(NICHE_TYPES.includes(type) ? { type, ideas: await rankNiches(type).catch(() => []) } : { error: 'Unknown channel type' }))
}

async function localOutliers(req, res) {
  const { findOutliers } = await import('../lib/outliers.js')
  const url = new URL(req.url, 'http://localhost')
  try {
    const out = await findOutliers({ niche: url.searchParams.get('niche') || 'all', days: url.searchParams.get('days') || 30 })
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(out))
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: e.message || 'Outliers failed' }))
  }
}

// Local only: the MCP connector (/mcp, its OAuth sign-in and metadata) and server-made videos run the real
// Vercel handlers here, so Claude Code (or MCP Inspector) can be pointed at http://localhost:<port>/mcp.
// MCP and server runs are switched on for this process only; the live site keeps its own settings.
// Runs are saved in the same Supabase store as live (SUPABASE_SERVICE_ROLE_KEY from .env.local), and paid
// steps go through the live gate, so a video made here uses the signed-in account's real credits.
try {
  const env = fs.readFileSync(path.join(ROOT, '.env.local'), 'utf8')
  for (const name of ['SUPABASE_SERVICE_ROLE_KEY', 'FAL_KEY']) {
    if (process.env[name]) continue
    const m = env.match(new RegExp('^' + name + '=(.*)$', 'm'))
    if (m) process.env[name] = m[1].trim().replace(/^"|"$/g, '')
  }
} catch (_) {}
if (process.env.VIDSO_MCP_ARCHIVED == null) process.env.VIDSO_MCP_ARCHIVED = '0'
if (process.env.TUBEOPS_SERVER_RUNS == null && process.env.SUPABASE_SERVICE_ROLE_KEY) process.env.TUBEOPS_SERVER_RUNS = '1'
const MCP_ROUTE = /^\/(mcp|api\/youtube\/(mcp|runs|channels)|oauth\/|api\/oauth\/|\.well-known\/(oauth-protected-resource|oauth-authorization-server))/
async function localApi(req, res) {
  // The handlers build links from these, and default to https on Vercel.
  if (!req.headers['x-forwarded-proto']) req.headers['x-forwarded-proto'] = 'http'
  const p = cleanPath(req.url)
  const mod = /^\/(api\/)?oauth\/|^\/\.well-known\//.test(p) ? '../api/oauth/[...path].js' : '../api/youtube/[...path].js'
  try {
    const { default: handler } = await import(mod)
    await handler(req, res)
  } catch (e) {
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: e.message || 'Local API failed' }))
  }
}

// Local only: paid steps (script, narration, render) go through the live site's gate, which adds the server secret
// Railway asks for. Without it Railway refuses them ("Please use TubeOps to do this") and a video stops at the script.
// The request carries the user's own sign-in, so it is charged to their account exactly as on the live site.
const LIVE = 'https://www.tubeops.pro'
async function liveGate(req, res) {
  try {
    const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await new Promise((ok, bad) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => ok(Buffer.concat(c))); req.on('error', bad) })
    const headers = {}
    for (const k of ['authorization', 'content-type', 'x-vidso-path', 'accept']) if (req.headers[k]) headers[k] = req.headers[k]
    const r = await fetch(LIVE + req.url, { method: req.method, headers, body })
    const out = Buffer.from(await r.arrayBuffer())
    res.writeHead(r.status, { 'Content-Type': r.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' })
    res.end(out)
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Could not reach the live site: ' + (e.message || e) }))
  }
}

const server = http.createServer((req, res) => {
  // Saving a finished video needs the gate secret, which only the live site has.
  if (req.method === 'POST' && cleanPath(req.url) === '/api/youtube/runs' && /[?&]op=save-render(&|$)/.test(req.url)) return liveGate(req, res)
  if (MCP_ROUTE.test(cleanPath(req.url) + '/')) return localApi(req, res)
  if (cleanPath(req.url).startsWith('/api/gate/')) return liveGate(req, res)
  if (req.method === 'GET' && cleanPath(req.url) === '/api/youtube/outliers') return localOutliers(req, res)
  if (req.method === 'GET' && cleanPath(req.url) === '/api/youtube/niches') return localNiches(req, res)
  const genRoute = req.method === 'POST' && (cleanPath(req.url).match(/^\/api\/generate\/(image|image-save)$/) || [])[1]
  if (genRoute) return localGenerate(req, res, genRoute)
  const agentRoute = req.method === 'POST' && (cleanPath(req.url).match(/^\/api\/youtube\/(manager|titles|publish|scenes|compose|channel|reference|thumbnail|ideas|retention|look|analyze|documentary)$/) || [])[1]
  if (agentRoute) return localAgentRoute(req, res, agentRoute)
  const rel = resolveRel(req.url)
  let file = safeFile(rel)
  if (MEDIA_DIR && rel.startsWith('/__media/')) {
    const abs = path.normalize(path.join(MEDIA_DIR, rel.slice('/__media/'.length)))
    file = abs.startsWith(MEDIA_DIR + path.sep) ? abs : null
  }
  if (!file) {
    res.writeHead(400)
    return res.end()
  }
  try {
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
  } catch (_) {}
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('Not found')
    }
    const type = TYPES[path.extname(file)] || 'application/octet-stream'
    // Byte ranges for audio and video, like the live CDN, so players can seek.
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''))
    if (range && /^(audio|video)\//.test(type)) {
      const size = data.length
      let start = range[1] === '' ? Math.max(0, size - Number(range[2] || 0)) : Number(range[1])
      let end = range[1] !== '' && range[2] !== '' ? Math.min(Number(range[2]), size - 1) : size - 1
      if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); return res.end() }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'no-store' })
      return res.end(data.subarray(start, end + 1))
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      ...(/^(audio|video)\//.test(type) ? { 'Accept-Ranges': 'bytes' } : {}),
    })
    res.end(withNoAuth(file, data))
  })
})

server.listen(PORT, HOST, () => {
  console.log('Preview  http://' + HOST + ':' + PORT + (NO_AUTH ? '/create (no login)' : '/login'))
})
