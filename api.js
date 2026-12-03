import { WHOP_CHECKOUT } from '/lib/whop-map.js'
import { normalizeTier } from '/lib/entitlements.js'
import { quotaView, unlockCopy } from '/lib/quota.js'
import { planIsActive, withCompedPlan } from '/lib/comped.js'
import { applyPaidGrant } from '/lib/paid-grant.js'
import { gateHref, studioGateHref } from '/lib/studio-gate.js'
import { isJsonSyntaxError, recoverScriptData } from '/lib/json-repair.js'
import { withNewVoices } from '/lib/voice-switch.js'
import {
  getToken,
  getRefreshToken,
  setSession,
  clearSession,
  sessionFromAuthPayload,
  tokenNeedsRefresh,
  jwtExpMs,
  isExpiredAuthError,
  isInvalidRefreshError,
  hasSessionSecrets,
  noteSignedOut,
} from '/lib/session-store.js'

const RAILWAY = 'https://vibrant-patience-production-a7f0.up.railway.app'
// The Railway API only accepts browser calls from the hosts below; every other
// host (tubeops.pro and previews) goes through the same-origin /rapi proxy in vercel.json.
const DIRECT_HOSTS = /^(localhost|127\.0\.0\.1|(www\.)?vidso\.pro|vidso-pi\.vercel\.app)$/
const BASE = (() => { try { return DIRECT_HOSTS.test(location.hostname) ? RAILWAY : location.origin + '/rapi' } catch { return RAILWAY } })()
// Public Supabase project used by the Railway API (iss claim on JWTs).
// Google OAuth starts here; tokens return to the app via redirect hash/query.
const SUPABASE_URL = 'https://ymtmgpgcmrazqeklixwf.supabase.co'

const RUN_START_MS = 55 * 60 * 1000

let refreshInFlight = null

/**
 * Refresh the session once. Supabase refresh tokens rotate: if two tabs (or two calls) refresh
 * with the same token, the second is rejected and used to log the user out. So refreshes are
 * serialised across tabs, and a rejection after another tab already stored a newer token counts
 * as success.
 */
async function refreshSessionOnce() {
  if (!refreshInFlight) {
    const tokenAtCall = getToken()
    const run = async () => {
      const rt = getRefreshToken()
      if (!rt) return false
      // Another tab may have refreshed while this one waited for the lock.
      const now = getToken()
      if (now && now !== tokenAtCall && !tokenNeedsRefresh(now)) return true
      try {
        const data = await reqTo(BASE + '/api/auth/refresh', 'POST', { refresh_token: rt }, false, {
          skipAuthRefresh: true,
        })
        const session = sessionFromAuthPayload(data)
        if (!session?.access_token) {
          const err = new Error('refresh returned no session')
          err.status = 502 // an odd reply, not a refusal: keep the sign-in and try again later
          throw err
        }
        setSession(session)
        return true
      } catch (e) {
        const latest = getRefreshToken()
        if (latest && latest !== rt) return true // rotated by another tab meanwhile
        if (isInvalidRefreshError(e, e?.status)) {
          e.code = e.code || 'refresh_invalid'
          // The sign-in is gone for good: sign out here and let the page send the user to /login,
          // instead of carrying on with "?" and "–" where the account should be.
          try { noteSignedOut(e) } catch (_) {}
          try { clearSession() } catch (_) {}
          try { window.dispatchEvent(new CustomEvent('tubeops:signed-out')) } catch (_) {}
        }
        throw e
      }
    }
    const locked = (typeof navigator !== 'undefined' && navigator.locks?.request)
      ? navigator.locks.request('tubeops-session-refresh', run)
      : run()
    refreshInFlight = Promise.resolve(locked).finally(() => {
      refreshInFlight = null
    })
  }
  return refreshInFlight
}

async function ensureFreshToken() {
  const token = getToken()
  if (!token) {
    if (!getRefreshToken()) return false
    return refreshSessionOnce()
  }
  if (!tokenNeedsRefresh(token)) return true
  if (!getRefreshToken()) return false
  try {
    return await refreshSessionOnce()
  } catch (e) {
    if (isInvalidRefreshError(e, e?.status)) throw e
    return !!getToken()
  }
}

/** Rebuild an access JWT from the stored refresh token after a reload. */
export async function restoreSession() {
  if (!hasSessionSecrets()) return false
  try {
    await ensureFreshToken()
  } catch (e) {
    if (isInvalidRefreshError(e, e?.status)) throw e
  }
  return !!getToken()
}

async function reqTo(url, method, body, isFormData = false, opts = {}) {
  if (!opts.skipAuthRefresh) {
    try { await ensureFreshToken() } catch (_) {}
  }
  const token = getToken()
  const headers = { ...(opts.headers || {}) }
  // Refresh calls must not send a stale Bearer — Railway treats it as auth failure.
  if (token && !opts.skipAuthRefresh) headers['Authorization'] = `Bearer ${token}`
  const hasBody = method !== 'GET' && method !== 'HEAD' && body != null
  if (!isFormData && hasBody) headers['Content-Type'] = 'application/json'
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 0
  const ctrl = timeoutMs ? new AbortController() : null
  const timer = timeoutMs ? setTimeout(() => ctrl.abort(), timeoutMs) : null
  let res
  let raw = ''
  try {
    res = await fetch(url, {
      method,
      headers,
      body: isFormData ? body : (hasBody ? JSON.stringify(body) : undefined),
      signal: ctrl ? ctrl.signal : undefined,
    })
    raw = await res.text()
  } catch (e) {
    // Keep what really happened (err.cause) and mark it a network blip so pollers can retry.
    const err = new Error(
      e && e.name === 'AbortError' ? 'That request timed out. Try again.'
        : res ? 'The server answered but the reply was cut off. Try again.'
          : "Can't reach TubeOps's servers right now. Check your connection and try again in a minute.",
    )
    err.cause = e
    err.network = true
    throw err
  } finally {
    if (timer) clearTimeout(timer)
  }
  let data = {}
  try { data = raw ? JSON.parse(raw) : {} } catch { data = { raw } }
  const recovered = opts.recoverScript ? recoverScriptData(data, raw) : null
  if (!res.ok) {
    if (recovered) return recovered
    // Never show a bare "Request failed": say what the server answered, or which status it gave.
    const text = raw && !raw.trim().startsWith('{') ? raw : (typeof data.raw === 'string' ? data.raw : '')
    const clean = String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180)
    const fallback = clean
      ? (res.status === 504 || /timed? ?out|timeout/i.test(clean) ? 'The server took too long to answer. Try again.' : res.status >= 502 && res.status <= 503 ? 'The server was busy. Try again in a moment.' : clean)
      : `The server couldn't finish that (error ${res.status}). Try again.`
    const msg = data.message || data.error || fallback
    if (!opts.skipAuthRefresh && !opts._authRetried && isExpiredAuthError(msg, res.status)) {
      try {
        if (await refreshSessionOnce()) {
          return reqTo(url, method, body, isFormData, { ...opts, _authRetried: true })
        }
      } catch (_) {}
    }
    const err = new Error(
      isJsonSyntaxError(msg)
        ? 'Script JSON was incomplete. Try Generate Script again.'
        : msg,
    )
    err.status = res.status
    err.code = isJsonSyntaxError(msg) ? 'json_parse' : data.error
    err.needsPlan = res.status === 402
    err.needsUpgrade = res.status === 403
    throw err
  }
  // Something that can cost credits has started: the page checks the balance again.
  if (method === 'POST' && /\/api\/generate\/image(\?|$)|\/faceless(\/|\?p=)media(\/refund)?($|&)/.test(url)) {
    try { window.dispatchEvent(new CustomEvent('tubeops:credits')) } catch (_) {}
  }
  return recovered || data
}

async function req(method, path, body, isFormData = false) {
  return reqTo(BASE + path, method, body, isFormData)
}

function sameOriginApi(path) {
  try {
    if (typeof location !== 'undefined' && /^https?:/.test(location.origin)) return location.origin + path
  } catch (_) {}
  return ''
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function generateFalMedia(body, { timeoutMs, waitLabel, onStart } = {}) {
  const startUrl = sameOriginApi('/api/generate/image')
  if (!startUrl) throw new Error((waitLabel || 'Generation') + ' is only available on the live app.')
  const start = await reqTo(startUrl, 'POST', body)
  if (Array.isArray(start.urls) && start.urls.length) return start
  if (!start.statusUrl || !start.responseUrl) throw new Error('Could not start the job.')
  try { onStart?.({ statusUrl: start.statusUrl, responseUrl: start.responseUrl, handle: start.handle || '' }) } catch (_) {}
  return waitForFal(start, body, { timeoutMs, waitLabel })
}

/** Wait for a job that has already started (and been paid for). Starts nothing. */
async function waitForFal(start, body = {}, { timeoutMs, waitLabel } = {}) {
  const pollUrl = sameOriginApi('/api/generate/image-status')
  const deadline = Date.now() + (Number(timeoutMs) > 0 ? Number(timeoutMs) : 180000)
  const base = body.kind === 'video' ? 4000 : 1800
  let misses = 0
  let lastErr = null
  while (Date.now() < deadline) {
    // Back off after failed checks: 2s, 4s, then 6s at most on top of the normal pace.
    await sleep(base + Math.min(6000, misses * 2000))
    let st
    try {
      st = await reqTo(pollUrl, 'POST', {
        statusUrl: start.statusUrl,
        responseUrl: start.responseUrl,
        // Lets the server give the credits back once if fal fails the job.
        ...(start.handle ? { handle: start.handle } : {}),
      }, false, { timeoutMs: 20000 })
      misses = 0
    } catch (e) {
      // The job keeps running (and is already paid for); one dropped check must not lose it.
      const transient = e?.network || (e?.status >= 500 && e?.status !== 501) || e?.status === 429 || e?.status === 408
      if (!transient) throw e
      lastErr = e
      if (++misses >= 8) throw e
      continue
    }
    if (st.done && Array.isArray(st.urls) && st.urls.length) {
      return {
        ...st,
        width: st.width || start.width,
        height: st.height || start.height,
        model: start.model || body.model,
        kind: st.kind || start.kind || body.kind || 'image',
        creditsCharged: start.creditsCharged,
        creditsRemaining: start.creditsRemaining,
        creditsLimit: start.creditsLimit,
      }
    }
  }
  if (lastErr && misses) throw lastErr
  throw new Error('Timed out waiting for the ' + (waitLabel || 'result') + '. Try again.')
}

function generateImageFal(body, { onStart } = {}) {
  // A film shot is checked too, and may be drawn again (lib/shot-check.js).
  return generateFalMedia(body, { timeoutMs: body?.check ? 540000 : 180000, waitLabel: 'image', onStart })
}

/**
 * The gate function only matches one segment after /api/gate, so a nested path
 * like /api/faceless/script has to travel as /api/gate/faceless?p=script. Sent
 * nested it 404s, and the caller silently falls through to the unmetered
 * upstream — which is how /api/media/concat surfaced as "Cannot POST".
 */
function gateUrl(path) {
  const origin = (typeof location !== 'undefined' && /^https?:/.test(location.origin)) ? location.origin : ''
  if (!origin) return ''
  return origin + gateHref(path)
}

async function gatedReq(method, path, body, opts = {}) {
  const url = gateUrl(path)
  if (url) {
    try {
      // The full path rides along in a header, so the gate never forwards a cut-down path.
      const full = String(path || '').split('?')[0].replace(/^\/api\//, '')
      return await reqTo(url, method, body, false, { ...opts, headers: { ...(opts.headers || {}), 'X-Vidso-Path': full } })
    } catch (e) {
      if (e.status !== 404) throw e
      // Only for running without our server (Railway refuses paid work that skips it), so make it visible.
      try { console.warn('[gate] no route for', path, '— using upstream directly') } catch (_) {}
    }
  }
  return reqTo(BASE + path, method, body, false, opts)
}

// Checkout URLs come from lib/whop-map.js (env-overridable plan IDs).

function appOrigin() {
  try { return location.origin } catch { return 'https://www.tubeops.pro' }
}

function emailFromToken() {
  try {
    const token = getToken()
    if (!token) return ''
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return String(payload.email || payload.user_email || '').trim()
  } catch { return '' }
}

function formatQuota(me, usage) {
  return quotaView(me, usage).compact
}

function planReady(me, expectedTier) {
  if (!planIsActive(me)) return false
  const want = normalizeTier(expectedTier)
  if (!want) return true
  const got = normalizeTier(me.plan || me.plan_tier)
  if (!got) return true
  return got === want
}

/** The creator who referred this visitor (lib/referral.js), or ''. */
function referralName() {
  try { return String(window.TubeOpsRef?.get?.() || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40) } catch (_) { return '' }
}

function checkoutUrl(tier, interval, opts = {}) {
  const email = String(opts.email || emailFromToken() || '').trim()
  if (!email || !email.includes('@')) return ''
  // The paywall calls it 'annual'; the Whop links are keyed '_yearly'.
  const cycle = interval === 'annual' || interval === 'yearly' ? 'yearly' : 'monthly'
  const base = WHOP_CHECKOUT[`${tier}_${cycle}`]
  if (!base) return ''
  const u = new URL(base)
  const userId = opts.userId ? String(opts.userId) : ''
  u.searchParams.set('email', email)
  u.searchParams.set('email.disabled', '1')
  const ret = `${opts.origin || appOrigin()}/video-generation?billing=success`
  u.searchParams.set('redirect', ret)
  u.searchParams.set('return_url', ret)
  if (userId) {
    u.searchParams.set('metadata[user_id]', userId)
    u.searchParams.set('metadata[vidso_user_id]', userId)
  }
  u.searchParams.set('metadata[email]', email)
  if (tier) u.searchParams.set('metadata[tier]', String(tier))
  // Creator referral: Whop credits its affiliate with this username (`a`), and the purchase keeps the name.
  const ref = referralName()
  if (ref) { u.searchParams.set('a', ref); u.searchParams.set('metadata[ref]', ref) }
  return u.toString()
}

// Why the last sync said "not paid" — the paywall shows this instead of
// guessing, so a bad API key never looks like a missing purchase.
let _lastSync = null

async function recordCheckoutIntent(opts = {}) {
  const url = sameOriginApi('/api/billing/intent')
  if (!url) return null
  try {
    return await reqTo(url, 'POST', {
      tier: opts.tier || '',
      cycle: opts.cycle || '',
      origin: opts.origin || appOrigin(),
      ref: referralName(),
      fbp: opts.fbp || '',
      fbc: opts.fbc || '',
      test_event_code: opts.testEventCode || opts.test_event_code || '',
    })
  } catch (_) {
    return null
  }
}

async function billingSync(opts = {}) {
  const url = sameOriginApi('/api/billing/sync')
  if (!url) {
    _lastSync = { active: false, configured: false, reason: 'local' }
    return _lastSync
  }
  try {
    _lastSync = await reqTo(url, 'POST', { force: !!opts.force, paidEmail: opts.paidEmail || '' })
    return _lastSync
  } catch (e) {
    if (e.status === 404 || e.status === 501) {
      _lastSync = { active: false, configured: false, reason: 'missing_route' }
      return _lastSync
    }
    _lastSync = { active: false, reason: 'sync_failed', message: e.message }
    throw e
  }
}

function lastSync() {
  return _lastSync
}

/** Human copy for a failed sync, used by the paywall. */
function syncProblem(sync) {
  const s = sync || _lastSync
  if (!s || s.active) return ''
  if (s.reason === 'missing_key' || s.reason === 'missing_route') {
    return 'Billing checks are not configured on this deployment yet. Contact support and we will unlock it by hand.'
  }
  if (s.reason === 'bad_key' || s.reason === 'missing_permission') {
    return 'We could not read your payment from Whop because of a billing configuration problem on our side, not yours. Contact support and we will unlock it right away.'
  }
  if (s.reason === 'whop_error' || s.reason === 'sync_failed') {
    return 'Whop did not answer when we checked your payment. Wait a moment and try checkout again, or contact support.'
  }
  if (s.reason === 'missing_identity') {
    return 'This account has no email, so there is nothing to match against Whop. Contact support.'
  }
  if (s.reason === 'need_checkout') {
    return 'Start checkout from this signed-in account first. Apple Hide My Email is a different address than your TubeOps login.'
  }
  if (s.reason === 'inconclusive') {
    return 'We could not find your payment in Whop yet. Email support@tubeops.pro with your Whop receipt and we will unlock it right away.'
  }
  if (s.reason === 'membership_taken') {
    return 'That payment is already attached to another TubeOps account. Sign in there, or contact support.'
  }
  return ''
}

function mergeSync(me, sync) {
  if (!me || !sync?.active) return me
  if (sync.tier) return applyPaidGrant(me, sync)
  return { ...me, plan_status: 'active', active: true }
}

async function waitForProvisioned({ expectedTier, timeoutMs = 120000, intervalMs = 2500, onTick, paidEmail } = {}) {
  const started = Date.now()
  let last = null
  let force = true
  let syncedAt = 0
  let lastSync = null
  while (Date.now() - started < timeoutMs) {
    try {
      last = withCompedPlan(await req('GET', '/api/user/me'))
      if (!planIsActive(last)) {
        // The account check every tick, the deep Whop lookup only every 15s: a lookup per tick
        // (about 48 in two minutes) risks Whop rate-limiting every buyer at once.
        if (force || Date.now() - syncedAt >= 15000) {
          lastSync = await billingSync({ force, paidEmail })
          syncedAt = Date.now()
          force = false
        }
        if (lastSync) last = mergeSync(last, lastSync)
      }
      if (typeof onTick === 'function') onTick(last)
      const active = planIsActive(last)
      const ready = planReady(last, expectedTier)
      const late = active && Date.now() - started > timeoutMs - 10000
      if (ready || late) return last
    } catch (e) {
      if (typeof onTick === 'function') onTick(null, e)
    }
    await new Promise(r => setTimeout(r, intervalMs))
  }
  return last
}

export const api = {
  auth: {
    signup:  async (email, password, name) => {
      const data = await req('POST', '/api/auth/signup',  { email, password, name })
      const session = sessionFromAuthPayload(data)
      // With email confirmation on, the account exists but has no session until
      // the link in the email is clicked.
      if (!session) {
        if (data && (data.user || data.data?.user || data.id || data.email)) return { ...data, session: null, needsConfirmation: true }
        throw new Error('Signup returned no session')
      }
      return { ...data, session }
    },
    login:   async (email, password) => {
      const data = await req('POST', '/api/auth/login',   { email, password })
      const session = sessionFromAuthPayload(data)
      if (!session) throw new Error('Login returned no session')
      return { ...data, session }
    },
    // Ends this browser's sign-in only. The Railway logout doesn't say which sign-ins it ends, and
    // Supabase's default is every one the account has, on every device.
    logout:  ()                      => reqTo(sameOriginApi('/api/oauth/sign-out'), 'POST', {}, false, { timeoutMs: 8000 }),
    refresh: async (refresh_token) => {
      const data = await reqTo(BASE + '/api/auth/refresh', 'POST', { refresh_token }, false, {
        skipAuthRefresh: true,
      })
      const session = sessionFromAuthPayload(data)
      if (!session) throw new Error('refresh returned no session')
      return { ...data, session }
    },
    // Google OAuth via Supabase Auth (implicit redirect with tokens in URL hash).
    googleStartUrl: (redirect_to) =>
      `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirect_to)}&prompt=select_account`,
  },
  user: {
    me: async () => {
      const me = await req('GET', '/api/user/me')
      try {
        const u = await gatedReq('GET', '/api/usage')
        if (u && (u.long_form_used != null || u.short_form_used != null || u.studio_credits_used != null)) {
          me.long_form_used = u.long_form_used
          me.short_form_used = u.short_form_used
          if (u.studio_credits_used != null) me.studio_credits_used = u.studio_credits_used
          if (u.studio_credits_limit != null) me.studio_credits_limit = u.studio_credits_limit
          if (u.studio_credits_remaining != null) me.studio_credits_remaining = u.studio_credits_remaining
        }
      } catch (_) {}
      let user = withCompedPlan({ ...me, email: me.email || emailFromToken() })
      if (!planIsActive(user)) {
        try { user = mergeSync(user, await billingSync()) } catch (_) {}
      }
      return user
    },
    usage: () => req('GET', '/api/user/usage'),
    /** The real credit balance, as the server charges it (Railway's own usage doesn't know about credits). */
    credits: () => gatedReq('GET', '/api/usage'),
  },
  upload: {
    // Straight to Railway: through /rapi the file would go through the website's host, which charges for it.
    file: (formData) => reqTo(RAILWAY + '/api/upload', 'POST', formData, true),
    list: ()         => req('GET',  '/api/upload'),
    del:  (id)       => req('DELETE', `/api/upload/${id}`),
  },
  tts: {
    // Plus the ElevenLabs voices that replace the ones ending on 31 Dec 2026.
    voices:   ()      => reqTo(BASE + '/api/tts/voices', 'GET', undefined, false, { timeoutMs: 12000 }).then((d) => withNewVoices(d)),
    generate: (body)  => gatedReq('POST', '/api/tts/generate', body),
    library:  ()      => req('GET',  '/api/tts/library'),
    deleteVo: (id)    => req('DELETE', `/api/tts/library/${id}`),
  },
  generate: {
    image: (body, opts) => generateImageFal(body, opts),
    /** Collect a picture that was already started and paid for. Starts nothing. */
    wait: (started) => waitForFal(started, {}, { timeoutMs: 180000, waitLabel: 'image' }),
    // Clips can sit in fal's queue for minutes before they start; 15 minutes covers a busy queue.
    video: (body) => generateFalMedia({ ...body, kind: 'video' }, { timeoutMs: 900000, waitLabel: 'video' }),
    imageSave: (body) => {
      const url = sameOriginApi('/api/generate/image-save')
      if (!url) throw new Error('Image history is only available on the live app.')
      return reqTo(url, 'POST', body)
    },
    images: (opts = {}) => {
      const base = sameOriginApi('/api/generate/images')
      if (!base) throw new Error('Image history is only available on the live app.')
      const q = new URLSearchParams()
      if (opts.offset) q.set('offset', String(opts.offset))
      if (opts.limit) q.set('limit', String(opts.limit))
      if (opts.favorites) q.set('favorites', '1')
      const qs = q.toString()
      return reqTo(base + (qs ? '?' + qs : ''), 'GET')
    },
    imagePatch: (id, body) => {
      const url = sameOriginApi('/api/generate/images/' + encodeURIComponent(id))
      if (!url) throw new Error('Image history is only available on the live app.')
      return reqTo(url, 'PATCH', body)
    },
    imageDelete: (id) => {
      const url = sameOriginApi('/api/generate/images/' + encodeURIComponent(id))
      if (!url) throw new Error('Image history is only available on the live app.')
      return reqTo(url, 'DELETE')
    },
  },
  studio: {
    list: (opts = {}) => {
      const q = new URLSearchParams()
      if (opts.offset) q.set('offset', String(opts.offset))
      if (opts.limit) q.set('limit', String(opts.limit))
      if (opts.q) q.set('q', opts.q)
      if (opts.sort) q.set('sort', opts.sort)
      if (opts.favorites) q.set('favorites', '1')
      const rel = '/projects' + (q.toString() ? '?' + q.toString() : '')
      const url = sameOriginApi(studioGateHref(rel))
      if (!url) throw new Error('Faceless Studio is only available on the live app.')
      return reqTo(url, 'GET')
    },
    create: (body) => {
      const url = sameOriginApi(studioGateHref('/projects'))
      if (!url) throw new Error('Faceless Studio is only available on the live app.')
      return reqTo(url, 'POST', body)
    },
    get: (id) => {
      const url = sameOriginApi(studioGateHref('/projects/' + encodeURIComponent(id)))
      if (!url) throw new Error('Faceless Studio is only available on the live app.')
      return reqTo(url, 'GET')
    },
    patch: (id, body) => {
      const url = sameOriginApi(studioGateHref('/projects/' + encodeURIComponent(id)))
      if (!url) throw new Error('Faceless Studio is only available on the live app.')
      return reqTo(url, 'PATCH', body)
    },
    jobs: (opts = {}) => {
      const q = new URLSearchParams()
      if (opts.offset) q.set('offset', String(opts.offset))
      if (opts.limit) q.set('limit', String(opts.limit))
      if (opts.favorites) q.set('favorites', '1')
      if (opts.project_id) q.set('project_id', opts.project_id)
      const rel = '/jobs' + (q.toString() ? '?' + q.toString() : '')
      const url = sameOriginApi(studioGateHref(rel))
      if (!url) throw new Error('Faceless Studio is only available on the live app.')
      return reqTo(url, 'GET')
    },
  },
  transcribe: {
    start: (file_url) => gatedReq('POST', '/api/transcribe', { file_url }),
    poll:  (jobId)    => req('GET',  `/api/transcribe/${jobId}`),
  },
  download: {
    info:      (url) => req('POST', '/api/download/info', { url }),
    search:    (q, limit) => req('POST', '/api/download/search', { q, limit }),
    analyze:   (url) => gatedReq('POST', '/api/download/analyze', { url }),
    streamUrl: (url) => `${BASE}/api/download/stream?url=${encodeURIComponent(url)}&token=${encodeURIComponent(getToken())}`,
    clipUrl:   (url, start, end, frame, crop) => {
      const params = [
        `url=${encodeURIComponent(url)}`,
        `start=${start}`,
        `end=${end}`,
        `token=${encodeURIComponent(getToken())}`,
      ]
      if (frame && frame !== 'original') params.push(`frame=${frame}`)
      if (crop && crop !== 'fit') params.push(`crop=${encodeURIComponent(crop)}`)
      return `${BASE}/api/download/clip?${params.join('&')}`
    },
  },
  autoclip: {
    start: (file_url) => gatedReq('POST', '/api/autoclip', { file_url }),
    poll:  (jobId, count, genre) => req('GET',  `/api/autoclip/${jobId}?count=${count || 5}${genre ? `&genre=${encodeURIComponent(genre)}` : ''}`),
  },
  caption: {
    // Burn captions onto the video. Returns an object URL for a video blob.
    // style: preset key (karaoke|karaoke_yellow|clean|boxed|bangers|...)
    // position: optional { x, y } each 0..1, or null for the style default.
    // custom: optional { font, sizePct, outline, outlineWidthPct } manual overrides.
    burn: async (jobId, url, style, position, custom) => {
      const res = await fetch(BASE + '/api/caption/burn', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId, url, style, position: position || undefined, custom: custom || undefined }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        const err = new Error(data.message || data.error || 'Caption burn failed')
        err.status = res.status
        err.needsPlan = res.status === 402
        throw err
      }
      return URL.createObjectURL(await res.blob())
    },
  },
  reframe: {
    // Step 1: kick off download + subject tracking for a URL. Returns { jobId }.
    start: (url) => req('POST', '/api/reframe', { url }),
    // Step 2: poll analysis status. Returns { status: 'processing'|'ready'|'error', duration, width, height, error }.
    poll: (jobId) => req('GET', `/api/reframe/${jobId}`),
    // Step 3: render with chosen aspect/layout (fast — reuses the cached download
    // + tracking data). Returns an object URL for the mp4 blob, or throws with
    // err.needsPlan if the user is gated by the paid-only check.
    render: async (jobId, opts = {}) => {
      const res = await fetch(BASE + `/api/reframe/${jobId}/render`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ aspect: opts.aspect, layout: opts.layout, fitCrop: opts.fitCrop, start: opts.start, end: opts.end }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        const err = new Error(data.message || data.error || 'Reframe failed')
        err.status = res.status
        err.needsPlan = res.status === 402
        throw err
      }
      return URL.createObjectURL(await res.blob())
    },
  },
  ranking: {
    start: (body) => req('POST', '/api/ranking', body),
    poll:  (jobId) => req('GET', `/api/ranking/${jobId}`),
    download: async (jobId) => {
      const res = await fetch(BASE + `/api/ranking/${jobId}/download`, {
        headers: { 'Authorization': `Bearer ${getToken()}` },
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        const err = new Error(data.message || data.error || 'Download failed')
        err.status = res.status
        throw err
      }
      return URL.createObjectURL(await res.blob())
    },
  },
  commentary: {
    // body: { file_url, trim:{start,end}, script, subtitle:{...}, shape:{aspect,bg}, audio:{...} }
    start: (body) => req('POST', '/api/commentary', body),
    // body: { topic, tone, length, hook, cta } → { script }
    script: (body) => req('POST', '/api/commentary/script', body),
    poll:  (jobId) => req('GET', `/api/commentary/${jobId}`),
    download: async (jobId) => {
      const res = await fetch(BASE + `/api/commentary/${jobId}/download`, {
        headers: { 'Authorization': `Bearer ${getToken()}` },
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        const err = new Error(data.message || data.error || 'Download failed')
        err.status = res.status
        throw err
      }
      return URL.createObjectURL(await res.blob())
    },
  },
  /** Server-side video runs (lib/runs-api.js): the video keeps going after the tab closes. */
  runs: {
    // One path segment only (Vercel's /api/youtube function): the action rides in the query.
    available: () => !!sameOriginApi('/api/youtube/runs'),
    // The server only ever gets the access token. Refresh tokens work once, so sharing this browser's
    // one signed it out when the server used it first. Start with a nearly full hour, so the video can
    // go on with the tab closed; after that it waits, and an open page (get/latest) hands it a new one.
    start: async (settings) => {
      const exp = jwtExpMs(getToken())
      if (exp && exp - Date.now() < RUN_START_MS && getRefreshToken()) { try { await refreshSessionOnce() } catch (_) {} }
      return reqTo(sameOriginApi('/api/youtube/runs?op=start'), 'POST', { settings })
    },
    get: (id) => reqTo(sameOriginApi('/api/youtube/runs?id=' + encodeURIComponent(id)), 'GET', undefined, false, { timeoutMs: 20000 }),
    latest: () => reqTo(sameOriginApi('/api/youtube/runs?op=latest'), 'GET', undefined, false, { timeoutMs: 20000 }),
    cancel: (id) => reqTo(sameOriginApi('/api/youtube/runs?op=cancel&id=' + encodeURIComponent(id)), 'POST', {}),
    edit: (id) => reqTo(sameOriginApi('/api/youtube/runs?op=edit&id=' + encodeURIComponent(id)), 'GET', undefined, false, { timeoutMs: 30000 }),
  },
  faceless: {
    presets: () => req('GET', '/api/faceless/presets'),
    // body: { topic, duration_id, duration (minutes), duration_seconds, target_words, aspect }
    script: (body, opts = {}) => gatedReq('POST', '/api/faceless/script', body, {
      timeoutMs: opts.timeoutMs || 120000,
      recoverScript: true,
    }),
    // body: { topic, section_id, heading, text, full_script } → rewritten section
    // Through the gate function (300s) rather than the /rapi proxy, whose own timeout cut slow rewrites.
    rewriteSection: (body, opts = {}) => gatedReq('POST', '/api/faceless/script/section', body, {
      timeoutMs: opts.timeoutMs || 120000,
      recoverScript: true,
    }),
    // body: { script, voice_id, voice_settings, aspect, duration_id } → { jobId }
    startMedia: (body) => gatedReq('POST', '/api/faceless/media', body),
    pollMedia: (jobId) => reqTo(BASE + `/api/faceless/media/${jobId}`, 'GET', null, false, { timeoutMs: 15000 }),
    /** Give back a failed narration job's credits (the server checks the job really failed). */
    refundMedia: (jobId) => gatedReq('POST', '/api/faceless/media/refund', { jobId }, { timeoutMs: 20000 }),
    concatVoiceovers: (urls) => gatedReq('POST', '/api/media/concat', { urls }),
    // body: { query, aspect } → { clips }
    searchBroll: (body) => gatedReq('POST', '/api/faceless/broll/search', body),
    // body: { voiceover_url, duration, words, timeline, aspect, caption, music }
    startRender: (body) => gatedReq('POST', '/api/faceless/render', body),
    // A status check that hangs must not freeze the render poll (it skips ticks while one is in flight).
    pollRender: (jobId) => reqTo(BASE + `/api/faceless/render/${jobId}`, 'GET', null, false, { timeoutMs: 30000 }),
    /** Railway puts a finished render in storage; returns { url }. */
    saveRender: (jobId, title) => reqTo(sameOriginApi('/api/youtube/runs?op=save-render'), 'POST', { jobId, title: title || '' }, false, { timeoutMs: 295000 }),
    /** The video itself, straight from Railway: only for when saving it failed. */
    downloadRender: async (jobId) => {
      const res = await fetch(RAILWAY + `/api/faceless/render/${jobId}/download`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        const err = new Error(data.message || data.error || 'Download failed')
        err.status = res.status
        err.needsPlan = res.status === 402
        throw err
      }
      return URL.createObjectURL(await res.blob())
    },
  },
  billing: {
    checkoutUrl,
    waitForProvisioned,
    sync: billingSync,
    recordCheckoutIntent,
    lastSync,
    syncProblem,
    formatQuota,
    quotaView,
    unlockCopy,
    canClip: async () => {
      try {
        const me = withCompedPlan(await req('GET', '/api/user/me'))
        return planIsActive(me)
      } catch { return false }
    },
  },
}

export { getToken, getRefreshToken, setSession, clearSession, tokenNeedsRefresh, isExpiredAuthError, isInvalidRefreshError, WHOP_CHECKOUT, ensureFreshToken, refreshSessionOnce }
