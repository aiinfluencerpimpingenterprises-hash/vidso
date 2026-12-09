import { NICHE_TYPES, rankNiches } from '../../lib/topic-research.js'
import { evaluateFeature, evaluatePlan, toHttp } from '../../lib/enforce.js'
import { cleanupStorage } from '../../lib/storage-cleanup.js'
import { cors, readJson, requireUser, send, bearer } from '../_lib/http.js'
import { handleRuns, ownedRun, ownerOf, sweepRuns } from '../../lib/runs-api.js'
import { handleSeries, seriesAvailable, seriesDeps } from '../../lib/series-api.js'
import { followUploadTime, sweepSeries } from '../../lib/series.js'
import { approveJob, skipJob } from '../../lib/youtube-auto.js'
import { redrawThumbnail } from '../../lib/upload-review.js'
import { forgetAccount, jobsFor, listAccounts, loadAutoSettings, processUpload, queueManualUpload, rememberAccount, retryJob, saveAutoSettings, DEFAULT_TIME, DEFAULT_TZ } from '../../lib/youtube-auto.js'
import {
  bridgeCookieHeader,
  clearYoutubeReconnect,
  deleteYoutubeRecord,
  exchangeGoogleCode,
  fetchYoutubeChannel,
  buildYoutubeConnect,
  loadYoutubeRecord,
  youtubeRecordCanUpload,
  mcpInitializeResult,
  MCP_PROTOCOL,
  mcpText,
  mcpTools,
  normalizePrivacy,
  parseCookies,
  parseMcpToolArgs,
  publicYoutubeStatus,
  readYoutubeConnectTicket,
  requestOrigin,
  requireYoutubeAccess,
  runMcpTool,
  saveYoutubeFromGoogleTokens,
  saveYoutubeRecord,
  uploadYoutubeFromArgs,
  openPayload,
  youtubeApiSubpath,
  youtubeConfigured,
  youtubeDedicatedOAuth,
  youtubeRedirectUri,
  YT_BRIDGE_COOKIE,
} from '../../lib/youtube.js'
import {
  mcpArchived,
  mcpResourceFromReq,
  protectedResourceMetadataPath,
  unwrapMcpBearer,
  wantsBrowserPage,
  wwwAuthenticate,
} from '../../lib/mcp-oauth.js'
import { MCP_OPEN_TOOLS } from '../../lib/vidso-mcp.js'
import { loadStoredChannels, mergeFromApp, saveStoredChannels } from '../../lib/channel-store.js'
import { readVideoCard, videoCardResources } from '../../lib/tubeops-mcp-widget.js'
import { TUBEOPS_MCP_ICONS } from '../../lib/tubeops-mcp-icon.js'
import { TUBEOPS_MCP_INSTRUCTIONS, TUBEOPS_OPEN_TOOLS, TUBEOPS_PLAN_NEEDED, runTubeopsMcpTool, tubeopsMcpTools } from '../../lib/tubeops-mcp.js'
import { resolveVidsoUser, runGatedApi } from '../../lib/gate-run.js'
import { brokenLinks, resolveAlt, runDocumentaryFind } from '../../lib/documentary.js'
import { runTitleAgent } from '../../lib/title-agent.js'
import { runShortAgent } from '../../lib/short-agent.js'
import { runFilmPlanner } from '../../lib/film-agent.js'
import { runThumbnailDirector, runThumbnailJudge } from '../../lib/thumbnail-agent.js'
import { runManagerAgent } from '../../lib/manager-agent.js'
import { runPublishAgent } from '../../lib/publish-agent.js'
import { cleanAvoid, runChannelAgent } from '../../lib/channel-agent.js'
import { runReferenceAgent } from '../../lib/reference-agent.js'
import { clampComposeSegments, runCompose, runJoinTool, runScenePlanner } from '../../lib/scene-agent.js'
import { findOutliers, normalizeQuery } from '../../lib/outliers.js'
import { aboutKey, dailyIdeas, ideasDay } from '../../lib/ideas-agent.js'
import { runRetentionReview } from '../../lib/retention-check.js'
import { kvGetJson, kvSetJsonTtl } from '../../lib/kv.js'

export const config = { maxDuration: 300 }

function pathOf(req) {
  return youtubeApiSubpath(req)
}

function redirect(res, url) {
  res.statusCode = 302
  res.setHeader('Location', url)
  res.setHeader('Cache-Control', 'no-store')
  res.end()
}

/** Only a path on this site: `//evil.com` and `/\\evil.com` are other hosts to a browser. */
export function safeReturnPath(path) {
  const p = String(path || '')
  if (!p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\')) return ''
  if (/[\u0000-\u001f\u007f\\]/.test(p)) return ''
  return p
}

export function appReturn(req, path, extra = {}) {
  const origin = requestOrigin(req)
  let u = new URL(safeReturnPath(path) || '/video-generation', origin)
  if (u.origin !== new URL(origin).origin) u = new URL('/video-generation', origin)
  Object.entries(extra).forEach(([k, v]) => {
    if (v != null && v !== '') u.searchParams.set(k, String(v))
  })
  return u.toString()
}

function wantsSse(req) {
  return String(req?.headers?.accept || '').includes('text/event-stream')
}

function sendRpc(req, res, status, body) {
  res.statusCode = status
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL)
  const json = JSON.stringify(body)
  if (wantsSse(req) && status === 200) {
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Connection', 'keep-alive')
    return res.end('event: message\ndata: ' + json + '\n\n')
  }
  res.setHeader('Content-Type', 'application/json')
  return res.end(json)
}

function rpc(req, res, id, result) {
  return sendRpc(req, res, 200, { jsonrpc: '2.0', id: id ?? null, result })
}

function rpcErr(req, res, id, code, message) {
  return sendRpc(req, res, 200, { jsonrpc: '2.0', id: id ?? null, error: { code, message } })
}

function queryTicket(req) {
  const fromQuery = req?.query?.ticket
  if (fromQuery) return String([].concat(fromQuery)[0] || '')
  return new URLSearchParams(String(req?.url || '').split('?')[1] || '').get('ticket') || ''
}

async function handleConnectStart(req, res) {
  if (!youtubeConfigured()) {
    return send(res, 501, { error: 'YouTube publishing is turned off on this deployment.' })
  }
  let payload
  try {
    payload = readYoutubeConnectTicket(queryTicket(req))
  } catch {
    return send(res, 400, {
      error: 'This YouTube connect link expired. Ask Claude for a new youtube_connect_url.',
    })
  }
  try {
    const started = buildYoutubeConnect({
      token: payload.token,
      req,
      returnTo: payload.ret || '/video-generation?youtube=connected',
    })
    if (started.bridge) res.setHeader('Set-Cookie', bridgeCookieHeader(started.bridge))
    if (!started.url || started.mode === 'gis') {
      return redirect(res, appReturn(req, '/youtube', { yt: '1', youtube: 'connect' }))
    }
    return redirect(res, started.url)
  } catch (e) {
    return send(res, e.status || 400, { error: e.message || 'Could not start YouTube connect' })
  }
}

async function handleStatus(req, res, token) {
  if (!youtubeConfigured()) {
    return send(res, 200, publicYoutubeStatus(null, req, {
      configured: false,
      message: 'YouTube publishing is not configured on this deployment yet.',
    }))
  }
  const rec = await loadYoutubeRecord(token).catch(() => null)
  return send(res, 200, publicYoutubeStatus(rec, req, { configured: true }))
}

async function handleConnect(req, res, token, body) {
  if (!youtubeConfigured()) {
    return send(res, 501, { error: 'YouTube publishing is turned off on this deployment.' })
  }
  try {
    const started = buildYoutubeConnect({
      token,
      req,
      returnTo: body.returnTo || req.query?.returnTo,
    })
    if (started.bridge) res.setHeader('Set-Cookie', bridgeCookieHeader(started.bridge))
    return send(res, 200, {
      url: started.url || '',
      mode: started.mode,
      clientId: started.clientId || '',
      scopes: started.scopes || '',
    })
  } catch (e) {
    return send(res, e.status || 400, { error: e.message || 'Could not start YouTube connect' })
  }
}

async function handleImport(req, res, token, body) {
  try {
    const rec = await saveYoutubeFromGoogleTokens(token, body)
    await keepAccountOnServer(token, rec)
    return send(res, 200, publicYoutubeStatus(rec, req, { configured: true }))
  } catch (e) {
    return send(res, e.status || 400, { error: e.message || 'Could not connect YouTube', code: e.code })
  }
}

async function handleCallback(req, res) {
  const originPath = '/video-generation'
  const cookies = parseCookies(req)
  const fail = (message) => redirect(res, appReturn(req, originPath, { youtube: 'error', youtube_error: message }))
  if (!youtubeDedicatedOAuth()) return fail('not_configured')
  const err = String(req.query.error || '')
  if (err) return fail(err.slice(0, 80))
  const code = String(req.query.code || '')
  if (!code) return fail('missing_code')
  let bridge
  let state
  try {
    bridge = openPayload(cookies[YT_BRIDGE_COOKIE] || '')
    state = openPayload(String(req.query.state || ''))
  } catch {
    return fail('expired')
  }
  if (!bridge?.token || state.n !== bridge.n) return fail('mismatch')
  const ret = bridge.ret || originPath
  try {
    const tokens = await exchangeGoogleCode({ code, redirectUri: youtubeRedirectUri(req) })
    if (!tokens.refresh_token && !tokens.access_token) return fail('no_token')
    let rec = await loadYoutubeRecord(bridge.token).catch(() => null) || {}
    rec.access_token = tokens.access_token
    rec.expiry = Date.now() + Math.max(60, Number(tokens.expires_in || 3600) - 30) * 1000
    if (tokens.refresh_token) rec.refresh_token = tokens.refresh_token
    if (!rec.refresh_token) return fail('no_refresh')
    const channel = await fetchYoutubeChannel(rec.access_token)
    rec.channel_id = channel.id
    rec.channel_title = channel.title
    rec.channel_thumb = channel.thumb
    rec.connected_at = new Date().toISOString()
    clearYoutubeReconnect(rec)
    if (rec.auto_upload == null) rec.auto_upload = false
    rec.privacy = normalizePrivacy(rec.privacy)
    await saveYoutubeRecord(bridge.token, rec)
    await keepAccountOnServer(bridge.token, rec)
    res.setHeader('Set-Cookie', bridgeCookieHeader('', { clear: true }))
    return redirect(res, appReturn(req, ret, { youtube: 'connected' }))
  } catch (e) {
    return fail(String(e.message || 'connect_failed').slice(0, 80))
  }
}

async function handleDisconnect(req, res, token) {
  const rec = await loadYoutubeRecord(token).catch(() => null)
  await deleteYoutubeRecord(token, rec)
  // Disconnecting stops automatic uploads to that channel too.
  try { const { user } = await requireUser(req, token); if (rec?.channel_id) await forgetAccount(ownerOf(user), rec.channel_id) } catch (_) {}
  return send(res, 200, publicYoutubeStatus(null, req, { configured: youtubeConfigured() }))
}

async function handleToken(req, res, token) {
  try {
    const rec = await requireYoutubeAccess(token)
    return send(res, 200, {
      accessToken: rec.access_token,
      expiresAt: rec.expiry,
      channel: { id: rec.channel_id, title: rec.channel_title, thumb: rec.channel_thumb },
      privacy: normalizePrivacy(rec.privacy),
    })
  } catch (e) {
    return send(res, e.status || 400, youtubeErrorBody(e, 'Could not get a YouTube token'))
  }
}

/** Error JSON with the code passed through, and a flag the app can show "Connect again" on. */
export function youtubeErrorBody(e, fallback) {
  return {
    error: e?.message || fallback,
    code: e?.code,
    ...(e?.code === 'reconnect' ? { needsReconnect: true } : {}),
  }
}

async function handleSettings(req, res, token, body) {
  // Railway or the record can fail here; answer JSON, never an HTML 500.
  try {
    const rec = await loadYoutubeRecord(token)
    if (!youtubeRecordCanUpload(rec)) {
      const code = rec?.channel_id ? 'reconnect' : 'not_connected'
      return send(res, 409, { error: 'Connect a YouTube channel first', code, ...(code === 'reconnect' ? { needsReconnect: true } : {}) })
    }
    if (body.autoUpload != null) rec.auto_upload = !!body.autoUpload
    if (body.privacy != null) rec.privacy = normalizePrivacy(body.privacy)
    await saveYoutubeRecord(token, rec)
    return send(res, 200, publicYoutubeStatus(rec, req, { configured: true }))
  } catch (e) {
    return send(res, e.status && e.status >= 400 && e.status < 600 ? e.status : 502, youtubeErrorBody(e, 'Could not save YouTube settings'))
  }
}

async function handleUpload(req, res, token, body) {
  try {
    const result = await uploadYoutubeFromArgs(token, body)
    return send(res, 200, result)
  } catch (e) {
    return send(res, e.status || 400, youtubeErrorBody(e, 'Upload failed'))
  }
}

/**
 * The connector offers the AI-video tools only (lib/tubeops-mcp.js). The older tools (stock-footage videos,
 * clips, thumbnails, YouTube upload…) are kept in lib/vidso-mcp.js and lib/youtube.js, hidden: set
 * LEGACY_MCP_TOOLS to true to offer them again.
 */
const LEGACY_MCP_TOOLS = false

async function handleMcpMessage(req, res, token, user, body) {
  const id = body?.id ?? null
  const method = String(body?.method || '')
  if (method === 'initialize') {
    const init = mcpInitializeResult(body?.params?.protocolVersion)
    // Resources: the in-chat video card (lib/tubeops-mcp-widget.js) the video tools point at.
    return rpc(req, res, id, LEGACY_MCP_TOOLS ? init : { ...init, capabilities: { ...init.capabilities, resources: { listChanged: false } }, serverInfo: { name: 'tubeops', title: 'TubeOps', version: '3.1.0', websiteUrl: 'https://www.tubeops.pro', icons: TUBEOPS_MCP_ICONS }, instructions: TUBEOPS_MCP_INSTRUCTIONS })
  }
  if (
    method === 'notifications/initialized' ||
    method === 'initialized' ||
    method === 'notifications/cancelled'
  ) {
    res.statusCode = 202
    return res.end()
  }
  if (method === 'ping') return rpc(req, res, id, {})
  if (method === 'tools/list') return rpc(req, res, id, { tools: LEGACY_MCP_TOOLS ? mcpTools() : tubeopsMcpTools() })
  if (method === 'resources/list') return rpc(req, res, id, { resources: LEGACY_MCP_TOOLS ? [] : videoCardResources() })
  if (method === 'resources/templates/list') return rpc(req, res, id, { resourceTemplates: [] })
  if (method === 'resources/read') {
    const page = LEGACY_MCP_TOOLS ? null : readVideoCard(String(body?.params?.uri || ''))
    return page ? rpc(req, res, id, page) : rpcErr(req, res, id, -32002, 'Resource not found')
  }
  if (method === 'prompts/list') return rpc(req, res, id, { prompts: [] })
  if (method !== 'tools/call') return rpcErr(req, res, id, -32601, 'Unknown method')

  const name = String(body.params?.name || '')
  const args = parseMcpToolArgs(body.params)
  const open = LEGACY_MCP_TOOLS ? MCP_OPEN_TOOLS : TUBEOPS_OPEN_TOOLS
  if (!open.has(name)) {
    const plan = evaluatePlan(user)
    if (!plan.ok) return rpc(req, res, id, { ...mcpText(LEGACY_MCP_TOOLS ? plan.message : TUBEOPS_PLAN_NEEDED), isError: true })
  }
  try {
    const result = LEGACY_MCP_TOOLS
      ? await runMcpTool(name, args, { token, req, user })
      : await runTubeopsMcpTool(name, args, { token, user, req, origin: requestOrigin(req), falKey: falKey(), ideas: ideasFor })
    return rpc(req, res, id, result)
  } catch (e) {
    if (e.code === -32601) return rpcErr(req, res, id, -32601, e.message || 'Unknown tool')
    return rpc(req, res, id, { ...mcpText(e.message || 'Tool failed'), isError: true })
  }
}

function sendMcpUnauthorized(req, res, message = 'Authentication required') {
  const origin = requestOrigin(req)
  const resource = mcpResourceFromReq(req)
  const meta = origin + protectedResourceMetadataPath(resource)
  res.setHeader('WWW-Authenticate', wwwAuthenticate(meta))
  res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL)
  return send(res, 401, { error: 'invalid_token', error_description: message })
}

async function requireMcpUser(req) {
  const raw = bearer(req)
  if (!raw) {
    const err = new Error('Missing token')
    err.status = 401
    throw err
  }
  const unwrapped = unwrapMcpBearer(raw)
  const token = unwrapped.token
  const user = await resolveVidsoUser(token)
  return { user, token }
}

async function handleMcp(req, res, token, user) {
  res.setHeader('MCP-Protocol-Version', MCP_PROTOCOL)
  if (req.method === 'GET') {
    res.setHeader('Allow', 'POST, OPTIONS')
    return send(res, 405, {
      error: 'Streamable HTTP MCP: POST JSON-RPC to this URL',
      name: 'vidso',
      protocolVersion: MCP_PROTOCOL,
    })
  }
  const body = await readJson(req)
  if (Array.isArray(body)) {
    if (!body.length) return rpcErr(req, res, null, -32600, 'Empty batch')
    return handleMcpMessage(req, res, token, user, body[0])
  }
  return handleMcpMessage(req, res, token, user, body)
}

function falKey() {
  return String(process.env.FAL_KEY || process.env.FAL_API_KEY || '').replace(/^Key\s+/i, '').trim()
}

// The manager prompt is paid per token, so its context has a hard size cap.
const MANAGER_CONTEXT_MAX = 8000

/** The manager's context, at most 8000 characters of JSON: a small known subset, else nothing. */
export function boundedManagerContext(context) {
  if (!context || typeof context !== 'object' || Array.isArray(context)) return {}
  let json = ''
  try { json = JSON.stringify(context) } catch (_) { return {} }
  if (json.length <= MANAGER_CONTEXT_MAX) return context
  const out = {}
  for (const [k, v] of Object.entries(context).slice(0, 40)) {
    if (v == null || typeof v === 'boolean' || typeof v === 'number') out[k] = v
    else if (typeof v === 'string') out[k] = v.slice(0, 300)
  }
  try { json = JSON.stringify(out) } catch (_) { return {} }
  return json.length <= MANAGER_CONTEXT_MAX ? out : {}
}

/** Scene agent: scene descriptions for AI visuals, and joining stills into clips (lib/scene-agent.js). */
async function handleScenes(req, res, body, mode) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'AI scenes are not configured on this deployment.' })
  try {
    if (mode === 'compose' && body?.op && body.op !== 'stills') return send(res, 200, await runJoinTool({ op: body.op, id: body.id, body, falKey: key }))
    if (mode === 'compose') return send(res, 200, await runCompose({ segments: clampComposeSegments(body?.segments), id: body?.id, ms: body?.ms, falKey: key }))
    const scenes = (Array.isArray(body?.scenes) ? body.scenes : []).slice(0, 200)
    const out = await runScenePlanner({ scenes, topic: String(body?.topic || '').slice(0, 300), styleName: String(body?.style || '').slice(0, 60), character: String(body?.character || '').slice(0, 300), stock: body?.stock === true, falKey: key })
    return send(res, 200, { scenes: out })
  } catch (e) {
    // A final failure (fal said the join failed) is 422 so the client stops polling and shows why.
    return send(res, e.terminal ? 422 : 502, { error: e.message || 'Scene agent failed' })
  }
}

/** Publish agent: YouTube description and tags for a finished video (see lib/publish-agent.js). */
async function handlePublish(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'Publish agent is not configured on this deployment.' })
  try {
    const out = await runPublishAgent({
      title: String(body?.title || '').slice(0, 200),
      topic: String(body?.topic || '').slice(0, 600),
      script: String(body?.script || '').slice(0, 6000),
      niche: String(body?.niche || '').slice(0, 80),
      falKey: key,
      model: process.env.PUBLISH_MODEL || undefined,
    })
    return send(res, 200, out)
  } catch (e) {
    return send(res, 502, { error: e.message || 'Publish agent failed' })
  }
}

/** Channel agent: a name and first-episode topics for a new channel (Manager setup). */
async function handleChannel(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'Channel agent is not configured on this deployment.' })
  try {
    const out = await runChannelAgent({
      genre: String(body?.genre || '').slice(0, 40),
      about: String(body?.about || '').slice(0, 300),
      niche: String(body?.niche || '').slice(0, 80),
      reference: Array.isArray(body?.reference) ? body.reference.slice(0, 8).map((t) => String(t).slice(0, 140)) : [],
      avoid: cleanAvoid(body?.avoid),
      style: String(body?.style || '').slice(0, 40),
      falKey: key,
    })
    return send(res, 200, out)
  } catch (e) {
    return send(res, 502, { error: e.message || 'Channel agent failed' })
  }
}

async function handleNiches(req, res) {
  const type = String(new URL(req.url, 'http://x').searchParams.get('type') || '').toLowerCase()
  if (!NICHE_TYPES.includes(type)) return send(res, 400, { error: 'Unknown channel type' })
  res.setHeader('Cache-Control', 'public, max-age=3600')
  try { return send(res, 200, { type, ideas: await rankNiches(type) }) } catch (_) { return send(res, 200, { type, ideas: [] }) }
}

/** Reference agent: read a YouTube channel the user wants to be like (public page + RSS only). */
async function handleReference(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'Reference reading is not configured on this deployment.' })
  try {
    return send(res, 200, await runReferenceAgent({ url: String(body?.url || '').slice(0, 300), falKey: key }))
  } catch (e) {
    return send(res, 400, { error: e.message || 'Could not read that channel' })
  }
}

/** Outliers for a niche (lib/outliers.js), shared by every user for 3 hours. */
async function cachedOutliers(query) {
  const q = normalizeQuery(query)
  const key = `outliers:v2:${q.niche}:${q.days}`
  try {
    const hit = await kvGetJson(key)
    if (hit && Array.isArray(hit.videos) && Date.now() - Date.parse(hit.updated) < 3 * 3600 * 1000) return hit
  } catch (_) {}
  const out = await findOutliers(q)
  // Keep only a full-enough scan, so a YouTube hiccup is not cached for everyone.
  if (out.scanned >= Math.ceil(out.channels * 0.7)) { try { await kvSetJsonTtl(key, out, 3 * 3600) } catch (_) {} }
  return out
}

/** Research page: breakout videos in a niche. */
async function handleOutliers(req, res) {
  const url = new URL(req.url || '/', 'http://x')
  try {
    return send(res, 200, await cachedOutliers({ niche: url.searchParams.get('niche') || 'all', days: url.searchParams.get('days') || 30 }))
  } catch (e) {
    return send(res, 502, { error: 'Could not load outliers right now. Try again in a minute.' })
  }
}

/** Daily ideas for one channel from its niche's outliers (lib/ideas-agent.js), made once a day per channel. */
async function handleIdeas(req, res, body) {
  const out = await ideasFor(body)
  return send(res, out.status, out.body)
}

/** GET: the account's saved channels. POST { list, removed }: the app's channels after a change. */
async function handleChannels(req, res, user) {
  const owner = String(user?.id || user?.user_id || user?.email || '').trim()
  if (!owner) return send(res, 400, { error: 'Your account has no id.' })
  try {
    if (req.method === 'GET') return send(res, 200, { list: await loadStoredChannels(owner) })
    if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' })
    const body = await readJson(req)
    const merged = mergeFromApp(await loadStoredChannels(owner), { list: body?.list, removed: body?.removed })
    return send(res, 200, { list: await saveStoredChannels(owner, merged) })
  } catch (e) {
    return send(res, e.status || 500, { error: e.message || 'Could not sync the channels.' })
  }
}

/** The ideas for one channel as { status, body }; also used by the MCP connector's topic_ideas. */
/**
 * Topic ideas for a daily series episode: the niche's breakout videos when TubeOps follows that niche, else (or when
 * those can't be made today) ideas from the channel's genre and description, as Create new episode makes them.
 */
async function seriesIdeasFor(body) {
  const known = normalizeQuery({ niche: String(body?.niche || '') }).niche !== 'all'
  if (known) {
    const out = await ideasFor(body)
    if (out.status < 400 && out.body?.ideas?.length) return out
  }
  const key = falKey()
  if (!key) return { status: 501, body: { error: 'Ideas are not configured on this deployment.' } }
  try {
    const out = await runChannelAgent({
      genre: String(body?.genre || '').slice(0, 40),
      about: String(body?.about || body?.channel || '').slice(0, 300),
      niche: String(body?.niche || '').slice(0, 80),
      avoid: cleanAvoid(body?.avoid),
      falKey: key,
    })
    const ideas = (out.topics || []).map((topic) => ({ topic }))
    return ideas.length ? { status: 200, body: { ideas } } : { status: 502, body: { error: 'No ideas came back.' } }
  } catch (e) {
    return { status: 502, body: { error: e.message || 'Could not make ideas right now.' } }
  }
}

async function ideasFor(body) {
  const key = falKey()
  if (!key) return { status: 501, body: { error: 'Ideas are not configured on this deployment.' } }
  const { niche } = normalizeQuery({ niche: String(body?.niche || '') })
  if (niche === 'all') return { status: 400, body: { error: 'Pick a niche first.' } }
  const about = String(body?.about || '').slice(0, 300)
  const channel = String(body?.channel || '').slice(0, 80)
  const avoid = (Array.isArray(body?.avoid) ? body.avoid : []).slice(0, 20).map((t) => String(t).slice(0, 120))
  const cacheKey = `ideas:v1:${ideasDay()}:${niche}:${aboutKey(about + '|' + channel)}`
  try {
    const hit = await kvGetJson(cacheKey)
    if (hit && Array.isArray(hit.ideas) && hit.ideas.length) return { status: 200, body: hit }
  } catch (_) {}
  try {
    const out = await dailyIdeas({ niche, about, channel, avoid, falKey: key, loadOutliers: cachedOutliers })
    try { await kvSetJsonTtl(cacheKey, out, 26 * 3600) } catch (_) {}
    return { status: 200, body: out }
  } catch (e) {
    return { status: 502, body: { error: e.message || 'Could not make ideas right now.' } }
  }
}

/** "Make one like this": read a YouTube video's look (closest art style and a short description). */
async function handleLook(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'Matching a look is not configured on this deployment.' })
  try {
    const { runLookMatch } = await import('../../lib/look-match.js')
    return send(res, 200, await runLookMatch({ url: String(body?.url || '').slice(0, 300), title: String(body?.title || '').slice(0, 160), falKey: key }))
  } catch (e) {
    return send(res, 502, { error: e.message || 'Could not read that video\'s look.' })
  }
}

/** Analyzer: score one YouTube video's title, thumbnail, hook and pacing (lib/video-analysis.js). */
async function handleAnalyze(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'The analyzer is not configured on this deployment.' })
  const { runVideoAnalysis } = await import('../../lib/video-analysis.js')
  const { youtubeVideoId } = await import('../../lib/look-match.js')
  const url = String(body?.url || '').slice(0, 300)
  const id = youtubeVideoId(url)
  if (!id) return send(res, 400, { error: 'That is not a YouTube video link.' })
  const transcript = String(body?.transcript || '').slice(0, 400000)
  const cacheKey = `analyze:v1:${id}:${transcript ? 'w' : 'n'}`
  if (body?.fresh !== true) {
    try {
      const hit = await kvGetJson(cacheKey)
      if (hit && Array.isArray(hit.areas) && hit.areas.length) return send(res, 200, hit)
    } catch (_) {}
  }
  try {
    const hint = { title: String(body?.hint?.title || '').slice(0, 200), uploader: String(body?.hint?.uploader || '').slice(0, 100), duration: Number(body?.hint?.duration) || 0 }
    const out = await runVideoAnalysis({ url, transcript, hint, falKey: key })
    try { await kvSetJsonTtl(cacheKey, out, 24 * 3600) } catch (_) {}
    return send(res, 200, out)
  } catch (e) {
    return send(res, 502, { error: e.message || 'Could not analyze that video.' })
  }
}

/** Retention check, AI pass: the weak moments in a script (lib/retention-check.js). Studio and Agency plans. */
async function handleRetention(req, res, user, body) {
  const gate = evaluateFeature({ user, feature: 'retention_score' })
  if (!gate.ok) { const http = toHttp(gate); return send(res, http.status, http.body) }
  const key = falKey()
  if (!key) return send(res, 501, { error: 'The retention review is not configured on this deployment.' })
  const sections = (Array.isArray(body?.sections) ? body.sections : []).slice(0, 30)
    .map((s) => ({ heading: String(s?.heading || '').slice(0, 120), text: String(s?.text || '').slice(0, 2400) }))
  try {
    return send(res, 200, await runRetentionReview({ title: String(body?.title || '').slice(0, 140), sections, falKey: key }))
  } catch (e) {
    return send(res, 502, { error: e.message || 'Could not review the script right now.' })
  }
}

/** Manager agent: what the crew should do with a chat message (see lib/manager-agent.js). */
async function handleManager(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'Manager agent is not configured on this deployment.' })
  const message = String(body?.message || '').trim()
  if (!message) return send(res, 400, { error: 'Empty message' })
  try {
    const styles = (Array.isArray(body.caption_styles) ? body.caption_styles : []).slice(0, 12)
      .map((x) => ({ id: String(x?.id || '').slice(0, 30), name: String(x?.name || '').slice(0, 40) })).filter((x) => x.id)
    const history = (Array.isArray(body.history) ? body.history : []).slice(-8)
      .map((h) => ({ from: h?.from === 'me' ? 'me' : 'manager', text: String(h?.text || '').slice(0, 300) }))
    const out = await runManagerAgent({
      message: message.slice(0, 1000),
      context: boundedManagerContext(body.context),
      history,
      captionStyles: styles,
      falKey: key,
      model: process.env.MANAGER_MODEL || undefined,
    })
    return send(res, 200, out)
  } catch (e) {
    return send(res, 502, { error: e.message || 'Manager agent failed' })
  }
}

/** Title agent: ranked title options for a video (see lib/title-agent.js). */
/** Thumbnail director: what one thumbnail shows (subject, shot, side, 0-4 words), before it is drawn. */
async function handleThumbnail(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'Thumbnail director is not configured on this deployment.' })
  try {
    // Judge mode: pick the better of the drawn candidates.
    if (Array.isArray(body?.images)) {
      return send(res, 200, await runThumbnailJudge({ images: body.images.slice(0, 4).map(String), title: String(body?.title || '').slice(0, 200), text: String(body?.text || '').slice(0, 60), texts: Array.isArray(body?.texts) ? body.texts.slice(0, 4).map((t) => String(t || '').slice(0, 60)) : null, falKey: key }))
    }
    const out = await runThumbnailDirector({
      title: String(body?.title || '').slice(0, 200),
      topic: String(body?.topic || '').slice(0, 400),
      hook: String(body?.hook || '').slice(0, 400),
      artStyle: String(body?.art_style || '').slice(0, 300),
      recipeKey: String(body?.recipe || '').slice(0, 30),
      avoid: String(body?.avoid || '').slice(0, 300),
      note: String(body?.note || '').slice(0, 300),
      count: Math.max(1, Math.min(4, Number(body?.count) || 1)),
      look: String(body?.look || '').slice(0, 40),
      aspect: body?.aspect === '9:16' ? '9:16' : '16:9',
      falKey: key,
    })
    return send(res, 200, out)
  } catch (e) {
    return send(res, 502, { error: e.message || 'Thumbnail director failed' })
  }
}

async function handleTitles(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'Title agent is not configured on this deployment.' })
  const topic = String(body?.topic || '').trim()
  if (!topic) return send(res, 400, { error: 'A topic is required.' })
  try {
    const out = await runTitleAgent({
      topic,
      hook: body.hook,
      script: String(body.script || '').slice(0, 6000),
      scriptTitle: body.script_title || body.scriptTitle,
      thumbnailText: body.thumbnail_text || body.thumbnailText,
      falKey: key,
      model: process.env.TITLE_MODEL || undefined,
    })
    return send(res, 200, out)
  } catch (e) {
    return send(res, 502, { error: e.message || 'Title agent failed' })
  }
}

/** One step of planning a film-look video (lib/film-agent.js). */
async function handleFilm(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'The film planner is not configured on this deployment.' })
  try {
    return send(res, 200, await runFilmPlanner({ body, falKey: key }))
  } catch (e) {
    return send(res, e.status || 502, { error: e.status ? e.message : 'The film planner is busy. Try again in a moment.' })
  }
}

/**
 * Documentary footage for a batch of shots (lib/documentary.js). Pexels clips come through Railway with the
 * user's own sign-in, like the stock search always did; only links pass through here, never the files.
 */
async function handleDocumentary(req, res, token, user, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'Documentaries are not configured on this deployment.' })
  // A Commons picture is copied into our storage by Railway (fal can't fetch Wikimedia), with the user's sign-in.
  const mirror = async (url) => {
    const out = await runGatedApi({ token, user, method: 'POST', subpath: 'faceless/footage/mirror', body: { url } })
    if (out?.status === 200 && out.body?.url) return String(out.body.url)
    throw new Error('Could not copy that picture')
  }
  // A kept candidate being used: open its file (NASA videos, DVIDS assets, Commons pictures through Railway).
  if (body?.resolve) {
    try { return send(res, 200, { url: await resolveAlt(body.resolve, { mirror }) }) } catch (_) { return send(res, 200, { url: '' }) }
  }
  // Which of a video's footage links no longer download, so they can be replaced before joining.
  if (Array.isArray(body?.check)) return send(res, 200, { bad: await brokenLinks(body.check).catch(() => []) })
  const aspect = body?.aspect === '9:16' ? '9:16' : '16:9'
  const pexels = async (query) => {
    const out = await runGatedApi({ token, user, method: 'POST', subpath: 'faceless/broll/search', body: { query, aspect, per_page: 6 } })
    return out?.status === 200 ? out.body?.clips || [] : []
  }
  try {
    const shots = await runDocumentaryFind({
      shots: Array.isArray(body?.shots) ? body.shots : [],
      topic: String(body?.topic || '').slice(0, 300),
      aspect,
      used: (Array.isArray(body?.used) ? body.used : []).slice(-400).map((u) => String(u).slice(0, 600)),
      falKey: key,
      pexels,
      mirror,
    })
    return send(res, 200, { shots })
  } catch (e) {
    return send(res, 502, { error: e.message || 'Could not find footage' })
  }
}

/** A Short's narration, written to its length. */
async function handleShort(req, res, body) {
  const key = falKey()
  if (!key) return send(res, 501, { error: 'The Shorts writer is not configured on this deployment.' })
  try {
    return send(res, 200, await runShortAgent({ body, falKey: key }))
  } catch (e) {
    return send(res, e.status || 502, { error: e.status ? e.message : 'The Shorts writer is busy. Try again in a moment.' })
  }
}

/**
 * A connected YouTube account is also kept on the server with its refresh token (lib/youtube-auto.js), so videos
 * can upload while the creator is away. Only accounts Google gave a refresh token for can be kept.
 */
async function keepAccountOnServer(token, rec) {
  try {
    const { user } = await requireUser(null, token)
    await rememberAccount(ownerOf(user), rec)
  } catch (e) {
    console.warn('[auto-upload] could not keep the account:', String(e?.message || '').slice(0, 120))
  }
}

/**
 * GET  /api/youtube/auto   the linked YouTube accounts and each channel's upload settings
 * POST /api/youtube/auto   { channel, settings }  save one channel's settings
 */
async function handleAuto(req, res, user, token) {
  const owner = ownerOf(user)
  try {
    let accounts = await listAccounts(owner)
    // Connected before automatic uploads existed: copy that connection to the server now.
    if (!accounts.length) {
      const rec = await loadYoutubeRecord(token).catch(() => null)
      if (rec?.refresh_token && !rec.needs_reconnect && await rememberAccount(owner, rec)) accounts = await listAccounts(owner)
    }
    if (req.method === 'POST') {
      const body = await readJson(req)
      const want = body?.settings || {}
      if (want.on && !accounts.some((a) => a.id === want.account && !a.needsReconnect)) {
        return send(res, 409, { error: 'Connect that YouTube channel first.', code: 'not_connected' })
      }
      const saved = await saveAutoSettings(owner, body?.channel, want)
      // A daily series on this channel is made for the new upload time (lib/series.js).
      try { await followUploadTime(owner, String(body?.channel || ''), saved) } catch (_) {}
      return send(res, 200, { channel: String(body?.channel || ''), settings: saved, accounts })
    }
    return send(res, 200, {
      configured: youtubeConfigured(),
      accounts,
      channels: await loadAutoSettings(owner),
      defaults: { mode: 'schedule', time: DEFAULT_TIME, tz: DEFAULT_TZ, reviewPrivacy: 'private' },
    })
  } catch (e) {
    return send(res, e.status || 500, { error: e.message || 'Could not load the upload settings' })
  }
}

/** GET /api/youtube/auto-status?ids=a,b — the YouTube upload state of these server videos. */
async function handleAutoStatus(req, res, user) {
  const ids = String(new URLSearchParams(String(req.url || '').split('?')[1] || '').get('ids') || '').split(',').map((x) => x.trim()).filter(Boolean)
  try { return send(res, 200, { uploads: await jobsFor(ownerOf(user), ids) }) } catch (e) { return send(res, 500, { error: e.message || 'Could not load the uploads' }) }
}

/** POST /api/youtube/auto-retry { runId } — try a failed upload again. */
async function handleAutoRetry(req, res, user) {
  const body = await readJson(req)
  try { return send(res, 200, { upload: await retryJob(ownerOf(user), String(body?.runId || '')) }) } catch (e) { return send(res, e.status || 500, { error: e.message || 'Could not retry' }) }
}

/**
 * Approve before posting: POST /api/youtube/auto-approve { runId, title?, thumbUrl? }, auto-skip { runId } and
 * auto-thumb { runId, note? } (draw the thumbnail again; charged like any thumbnail).
 */
async function handleAutoReview(req, res, user, token, sub) {
  const body = await readJson(req)
  const owner = ownerOf(user)
  const runId = String(body?.runId || '')
  try {
    if (sub === 'auto-approve') return send(res, 200, { upload: await approveJob(owner, runId, { title: String(body?.title || '').slice(0, 200), thumbUrl: String(body?.thumbUrl || '') }) })
    if (sub === 'auto-skip') return send(res, 200, { upload: await skipJob(owner, runId) })
    return send(res, 200, { upload: await redrawThumbnail({ owner, runId, note: String(body?.note || ''), token, origin: requestOrigin(req), falKey: falKey() }) })
  } catch (e) {
    return send(res, e.status || 500, { error: e.message || 'Could not do that', ...(e.upload ? { upload: e.upload } : {}) })
  }
}

/** POST /api/youtube/auto-upload { runId, account, mode, reviewPrivacy } — upload one finished server video now. */
async function handleAutoUploadOne(req, res, user) {
  const body = await readJson(req)
  try {
    const run = await ownedRun(user, String(body?.runId || ''))
    const owner = ownerOf(user)
    const accounts = await listAccounts(owner)
    const chosen = (await loadAutoSettings(owner))[run.settings?.channel || '']
    const account = String(body?.account || chosen?.account || accounts[0]?.id || '')
    if (!accounts.some((a) => a.id === account && !a.needsReconnect)) return send(res, 409, { error: 'Connect a YouTube channel first.', code: 'not_connected' })
    return send(res, 200, { upload: await queueManualUpload(owner, run, { account, mode: body?.mode || 'review', reviewPrivacy: body?.reviewPrivacy }) })
  } catch (e) {
    return send(res, e.status || 500, { error: e.message || 'Could not upload' })
  }
}

/** POST /api/youtube/auto-work?id&k — the next step of one upload. Its own key, no user: it runs with nobody signed in. */
async function handleAutoWork(req, res) {
  const q = new URLSearchParams(String(req.url || '').split('?')[1] || '')
  try {
    // The channel's niche steers the description's keywords, as when the app writes it.
    const nicheOf = async (job) => ((await loadStoredChannels(job.owner).catch(() => [])).find((c) => c.id === job.channel)?.niche || '')
    const out = await processUpload(q.get('id') || '', q.get('k') || '', { nicheOf })
    return send(res, out.status, out.body)
  } catch (e) {
    return send(res, 500, { error: e.message || 'Upload step failed' })
  }
}

/** Vercel cron sends `Authorization: Bearer $CRON_SECRET`; nothing else may trigger deletes. */
async function handleStorageCron(req, res) {
  const secret = String(process.env.CRON_SECRET || '').trim()
  if (!secret) return send(res, 503, { error: 'CRON_SECRET is not set' })
  const auth = String(req.headers.authorization || '')
  if (auth !== 'Bearer ' + secret) return send(res, 401, { error: 'Unauthorized' })
  const dryRun = /(?:^|[?&])dry=1(?:&|$)/.test(String(req.url || '').split('?')[1] || '')
  try {
    return send(res, 200, await cleanupStorage({ dryRun }))
  } catch (e) {
    return send(res, 500, { ok: false, error: e.message || 'Cleanup failed' })
  }
}

/** Vercel cron, every minute. Same secret as the storage job; it only restarts stuck videos. */
async function handleRunsCron(req, res) {
  const secret = String(process.env.CRON_SECRET || '').trim()
  if (!secret) return send(res, 503, { error: 'CRON_SECRET is not set' })
  if (String(req.headers.authorization || '') !== 'Bearer ' + secret) return send(res, 401, { error: 'Unauthorized' })
  try {
    const out = await sweepRuns()
    // Daily series (lib/series.js): start the episodes whose time has come. A failure here never stops the rest.
    let series = {}
    if (seriesAvailable()) {
      try { series = await sweepSeries(seriesDeps({ origin: requestOrigin(req), ideas: seriesIdeasFor })) } catch (e) { series = { seriesError: String(e?.message || '').slice(0, 120) } }
    }
    return send(res, 200, { ...out, ...series })
  } catch (e) {
    return send(res, 500, { ok: false, error: e.message || 'Sweep failed' })
  }
}

export default async function handler(req, res) {
  cors(req, res)
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    return res.end()
  }

  const sub = pathOf(req)
  // Daily storage cleanup (vercel.json crons). Shares this function because of Vercel's function cap.
  if (sub === 'cron/storage') return handleStorageCron(req, res)
  // Every minute: restart server-made videos that paused or went quiet (lib/runs-api.js sweepRuns).
  if (sub === 'cron-runs' || sub === 'cron/runs') return handleRunsCron(req, res) // one segment: Vercel routes no deeper under /api/youtube
  // Server-side video runs share this function (Vercel's function cap): /api/youtube/runs/…
  if (sub === 'runs' || sub.startsWith('runs/')) return handleRuns(req, res, sub.split('/').slice(1).filter(Boolean))
  if (sub === 'callback' && req.method === 'GET') {
    return handleCallback(req, res)
  }
  // Automatic YouTube uploads: each step is started by the step before or the minute job, with the job's own key.
  if (sub === 'auto-work' && req.method === 'POST') return handleAutoWork(req, res)
  if (sub === 'connect-start' && req.method === 'GET') {
    return handleConnectStart(req, res)
  }

  // "Let agent choose": channel ideas ranked by how their niche does on YouTube (lib/topic-research.js). Public: the
  // landing page uses it before sign-up, and the ranking is shared and kept 3 days, so traffic can't spend the quota.
  if (sub === 'niches' && req.method === 'GET') return handleNiches(req, res)
  if (sub === 'mcp') {
    // Archived. The upload and connect routes below are a separate feature and
    // stay live, so this guard is scoped to the MCP subpath only.
    if (mcpArchived(req)) return send(res, 404, { error: 'Not found' })
    if (wantsBrowserPage(req)) {
      // A person opening the MCP link lands on the setup page; AI apps never ask for HTML.
      res.statusCode = 302
      res.setHeader('Location', '/connect')
      res.setHeader('Cache-Control', 'no-store')
      return res.end()
    }
    let user
    let token
    try {
      ;({ user, token } = await requireMcpUser(req))
    } catch (e) {
      return sendMcpUnauthorized(req, res, e.message || 'Unauthorized')
    }
    return handleMcp(req, res, token, user)
  }

  let user
  let token
  try {
    ;({ user, token } = await requireUser(req))
  } catch (e) {
    return send(res, e.status || 401, e.body || { error: e.message || 'Unauthorized' })
  }

  // The account's channels, shared by the app and the MCP connector (lib/channel-store.js). Any signed-in account.
  if (sub === 'channels') return handleChannels(req, res, user)
  // Where a video's upload stands is shown even after a plan ends.
  if (sub === 'auto-status' && req.method === 'GET') return handleAutoStatus(req, res, user)
  // Daily series (lib/series-api.js): seen and turned off after a plan ends; turning one on checks the plan itself.
  if (sub === 'series' && (req.method === 'GET' || req.method === 'POST')) return handleSeries(req, res, user, { origin: requestOrigin(req), ideas: seriesIdeasFor })

  const plan = evaluatePlan(user)
  if (!plan.ok && sub !== 'status') {
    const http = toHttp(plan)
    return send(res, http.status, http.body)
  }

  if ((sub === 'status' || sub === '') && req.method === 'GET') return handleStatus(req, res, token)
  if (sub === 'connect' && (req.method === 'POST' || req.method === 'GET')) {
    const body = req.method === 'GET' ? {} : await readJson(req)
    return handleConnect(req, res, token, body)
  }
  if (sub === 'import' && req.method === 'POST') return handleImport(req, res, token, await readJson(req))
  if (sub === 'disconnect' && req.method === 'POST') return handleDisconnect(req, res, token)
  if (sub === 'token' && req.method === 'POST') return handleToken(req, res, token)
  if (sub === 'settings' && req.method === 'POST') return handleSettings(req, res, token, await readJson(req))
  if (sub === 'upload' && req.method === 'POST') return handleUpload(req, res, token, await readJson(req))
  if (sub === 'auto' && (req.method === 'GET' || req.method === 'POST')) return handleAuto(req, res, user, token)
  if (sub === 'auto-retry' && req.method === 'POST') return handleAutoRetry(req, res, user)
  if (sub === 'auto-upload' && req.method === 'POST') return handleAutoUploadOne(req, res, user)
  if ((sub === 'auto-approve' || sub === 'auto-skip' || sub === 'auto-thumb') && req.method === 'POST') return handleAutoReview(req, res, user, token, sub)
  if (sub === 'titles' && req.method === 'POST') return handleTitles(req, res, await readJson(req))
  if (sub === 'film' && req.method === 'POST') return handleFilm(req, res, await readJson(req))
  if (sub === 'short' && req.method === 'POST') return handleShort(req, res, await readJson(req))
  if (sub === 'documentary' && req.method === 'POST') return handleDocumentary(req, res, token, user, await readJson(req))
  if (sub === 'thumbnail' && req.method === 'POST') return handleThumbnail(req, res, await readJson(req))
  if (sub === 'manager' && req.method === 'POST') return handleManager(req, res, await readJson(req))
  if (sub === 'publish' && req.method === 'POST') return handlePublish(req, res, await readJson(req))
  if (sub === 'channel' && req.method === 'POST') return handleChannel(req, res, await readJson(req))
  if (sub === 'reference' && req.method === 'POST') return handleReference(req, res, await readJson(req))
  if ((sub === 'scenes' || sub === 'compose') && req.method === 'POST') return handleScenes(req, res, await readJson(req), sub)
  if (sub === 'outliers' && req.method === 'GET') return handleOutliers(req, res)
  if (sub === 'ideas' && req.method === 'POST') return handleIdeas(req, res, await readJson(req))
  if (sub === 'retention' && req.method === 'POST') return handleRetention(req, res, user, await readJson(req))
  if (sub === 'look' && req.method === 'POST') return handleLook(req, res, await readJson(req))
  if (sub === 'analyze' && req.method === 'POST') return handleAnalyze(req, res, await readJson(req))
  return send(res, 404, { error: 'Not found' })
}
