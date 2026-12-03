import { handleFacelessStudio } from '../../lib/faceless-studio-api.js'
import { isStudioGatePath, studioRouteFromReq } from '../../lib/studio-gate.js'
import { resolveVidsoUser, runGatedApi } from '../../lib/gate-run.js'
import { evaluatePlan, toHttp } from '../../lib/enforce.js'
import { joinNarrationOnRailway } from '../../lib/railway-media.js'

export const config = { maxDuration: 300 }

async function readJson(req) {
  // On Vercel, reading req.body throws on malformed JSON; treat that as an empty body, not a 500.
  let parsed
  try { parsed = req.body } catch (_) { return {} }
  if (parsed && typeof parsed === 'object' && !Buffer.isBuffer(parsed)) return parsed
  const chunks = []
  for await (const c of req) chunks.push(c)
  if (!chunks.length) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { return {} }
}

// Generating one video fires a burst of studio calls, and each one used to
// re-fetch /user/me plus a Whop entitlement lookup before doing any work.
const ME_TTL_MS = 15000
const ME_MAX = 32
const meCache = new Map()

function cachedMe(token) {
  const hit = meCache.get(token)
  if (!hit) return null
  if (Date.now() - hit.at > ME_TTL_MS) {
    meCache.delete(token)
    return null
  }
  return hit.user
}

function rememberMe(token, user) {
  if (meCache.size >= ME_MAX && !meCache.has(token)) {
    meCache.delete(meCache.keys().next().value)
  }
  meCache.set(token, { at: Date.now(), user })
}

/** Railway joins the parts and saves them: the audio never comes through here. */
async function concatVoiceoverParts(res, token, user, body) {
  const plan = evaluatePlan(user)
  if (!plan.ok) {
    const http = toHttp(plan)
    return send(res, http.status, http.body)
  }
  const urls = Array.isArray(body?.urls) ? body.urls.map((u) => String(u || '').trim()).filter(Boolean) : []
  if (urls.length < 2) return send(res, 400, { error: 'Need at least two voiceover parts' })
  if (urls.length > 24) return send(res, 400, { error: 'Too many voiceover parts' })
  // Nothing is fetched here. Railway only joins files in TubeOps' own storage.
  if (!urls.every((u) => /^https:\/\//i.test(u))) return send(res, 400, { error: 'Voiceover host not allowed' })
  return send(res, 200, await joinNarrationOnRailway(token, urls))
}

function send(res, status, body) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*')
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, x-vidso-studio, x-vidso-path')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS')
  if (req.method === 'OPTIONS') {
    res.statusCode = 204
    return res.end()
  }

  let route
  try {
    route = studioRouteFromReq(req)
  } catch (e) {
    // A path with `..`, `.`, encoded slashes and the like: refused before any upstream call.
    return send(res, e.status || 400, { error: e.message || 'Invalid API path', code: e.code || 'invalid_path' })
  }
  const { subpath, segs, query } = route
  const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return send(res, 401, { error: 'Missing token' })

  // Only studio reads reuse a cached identity. Quota and usage paths always
  // re-resolve so a fresh purchase or a spent generation is never stale.
  const studioPath = isStudioGatePath(subpath)
  let user = studioPath ? cachedMe(token) : null
  if (!user) {
    try {
      user = await resolveVidsoUser(token)
      if (studioPath) rememberMe(token, user)
    } catch (e) {
      return send(res, e.status || 401, e.body || { error: e.message || 'Unauthorized' })
    }
  }

  if (studioPath) {
    const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readJson(req)
    try {
      const out = await handleFacelessStudio({ token, user, method: req.method, segs, query, body })
      return send(res, out.status, out.body)
    } catch (e) {
      return send(res, e.status || 500, { error: e.message || 'Studio request failed' })
    }
  }

  try {
    const path = String(subpath).replace(/^\/+|\/+$/g, '')
    const body = req.method === 'GET' || req.method === 'HEAD' ? {} : await readJson(req)
    if (req.method === 'POST' && path === 'media/concat') {
      return await concatVoiceoverParts(res, token, user, body)
    }
    const out = await runGatedApi({
      token,
      user,
      method: req.method,
      subpath: path,
      body,
      query,
    })
    return send(res, out.status, out.body)
  } catch (e) {
    return send(res, e.status || 500, { error: e.message || 'Request failed' })
  }
}
