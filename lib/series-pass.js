/**
 * The pass a daily series video (lib/series.js) works with while nobody is signed in.
 *
 * A signed-in video works on the person's own sign-in, which lasts about an hour and can only be renewed by their
 * browser. A series makes a video every day at a set time, so its run carries this pass instead: signed here with
 * TUBEOPS_SERVICE_SECRET, a server-only secret shared with Railway and nothing else, naming one user and lasting
 * at most an hour. Railway (src/lib/seriesPass.js in the backend repo) checks it and acts as that user; this site's
 * own routes check sign-ins by asking Railway (/api/user/me), so they accept it the same way.
 *
 * Shaped like a JWT (header.payload.signature, base64url) so code that reads `exp`, `sub` or `email` from a sign-in
 * (lib/session-store.js jwtExpMs, lib/account.js) reads a pass the same way. typ "TOS" is never a Supabase sign-in.
 * Keep this format the same as the backend's copy: both test suites check one shared example pass.
 */
import { createHmac } from 'node:crypto'

export const PASS_TYP = 'TOS'
export const PASS_AUD = 'tubeops-series'
export const MIN_SECRET_LENGTH = 32
export const MAX_LIFETIME_S = 3600
export const DEFAULT_LIFETIME_S = 1800

const b64url = (s) => Buffer.from(s).toString('base64url')

function secretFrom(env) {
  const s = String(env?.TUBEOPS_SERVICE_SECRET || '').trim()
  return s.length >= MIN_SECRET_LENGTH ? s : ''
}

/** True when this deployment can sign passes, so series can run. */
export function seriesPassConfigured(env = process.env) {
  return !!secretFrom(env)
}

/** Sign a pass for one user. Throws when the secret isn't set. */
export function mintSeriesPass({ sub, email = '' }, { env = process.env, now = Date.now(), ttlS = DEFAULT_LIFETIME_S } = {}) {
  const secret = secretFrom(env)
  if (!secret) throw Object.assign(new Error('Daily series are not set up on this deployment.'), { status: 501, code: 'series_off' })
  if (!sub) throw Object.assign(new Error('The series has no account id.'), { status: 400 })
  const iat = Math.floor(now / 1000)
  const head = b64url(JSON.stringify({ alg: 'HS256', typ: PASS_TYP }))
  const body = b64url(JSON.stringify({ sub: String(sub), email: String(email || ''), aud: PASS_AUD, iat, exp: iat + Math.min(ttlS, MAX_LIFETIME_S) }))
  const sig = createHmac('sha256', secret).update(head + '.' + body).digest('base64url')
  return `${head}.${body}.${sig}`
}
