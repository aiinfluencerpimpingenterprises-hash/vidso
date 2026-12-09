// Server-side entitlement checks. Import these at generation endpoints.
// Client-side copies are UX only and must not be the gate.
//
// Quota accounting is Option 1: pass long_form_used / short_form_used for
// the current anniversary window. Do not increment counters for unlimited
// tiers; still return logUsage: true. Never convert a credit balance into
// video counts.

import {
  ENTITLEMENTS,
  GATED_FEATURES,
  TIERS,
  entitlementsFor,
  formatMinutes,
  formatQuotaLabel,
  isUnlimited,
  minTierForFeature,
  MAX_VIDEO_SECONDS,
  minTierForLength,
  minTierForQuota,
  planDisplayName,
  quotaLimit,
} from './entitlements.js'
import { resolveUserPlan } from './whop-map.js'
import { generationKindFromSeconds } from './quota.js'
import { compedTier, planIsActive, withCompedPlan } from './comped.js'

/** Temporary testing: unpaid accounts get Studio access. Keep false in production. */
export const PAYWALL_BYPASS = false

function bypassPaywall(env) {
  const src = env || (typeof process !== 'undefined' ? process.env : null)
  if (src && (src.PAYWALL_BYPASS === '0' || src.VIDSO_PAYWALL_BYPASS === '0')) return false
  return PAYWALL_BYPASS
}

export function denial(status, code, message, extra = {}) {
  return {
    ok: false,
    status,
    code,
    message,
    ...extra,
  }
}

export function allow(extra = {}) {
  return { ok: true, ...extra }
}

export function resolveAccess(user, env) {
  if (!user) {
    return { active: false, tier: null, cycle: null, legacy: false, entitlements: null }
  }
  const granted = withCompedPlan(user)
  const active = planIsActive(granted)
  const resolved = resolveUserPlan(granted, env)
  const gifted = compedTier(granted)
  if (gifted) {
    return {
      active: true,
      tier: gifted,
      cycle: granted.plan_interval || (gifted === 'studio' || gifted === 'agency' ? 'yearly' : 'monthly'),
      legacy: false,
      planId: resolved.planId,
      entitlements: entitlementsFor(gifted),
    }
  }
  if (!active && bypassPaywall(env)) {
    return {
      active: true,
      tier: 'studio',
      cycle: 'monthly',
      legacy: false,
      planId: resolved.planId,
      entitlements: entitlementsFor('studio'),
    }
  }
  return {
    active,
    tier: resolved.tier,
    cycle: resolved.cycle,
    legacy: resolved.legacy,
    planId: resolved.planId,
    entitlements: entitlementsFor(resolved.tier, resolved.cycle),
  }
}

function kindLabel(kind) {
  return kind === 'short_form' ? 'short-form' : 'long-form'
}

export function evaluatePlan(user, env) {
  const access = resolveAccess(user, env)
  if (!access.active) {
    return denial(402, 'no_active_plan', 'An active TubeOps plan is required.')
  }
  if (access.legacy) {
    return allow({
      legacy: true,
      increment: false,
      logUsage: true,
      access,
      message: 'Legacy plan: keep existing access. New per-type quotas are not applied.',
    })
  }
  if (!access.tier || !access.entitlements) {
    return denial(402, 'no_active_plan', 'An active TubeOps plan is required.')
  }
  return allow({ access, legacy: false })
}

export function evaluateQuota({ user, kind, used = 0, env } = {}) {
  const plan = evaluatePlan(user, env)
  if (!plan.ok) return plan
  if (plan.legacy) return plan
  if (kind !== 'long_form' && kind !== 'short_form') {
    return denial(400, 'invalid_kind', 'Generation kind must be long_form or short_form.')
  }
  const limit = quotaLimit(plan.access.tier, kind)
  const name = planDisplayName(plan.access.tier)
  if (isUnlimited(limit)) {
    return allow({
      access: plan.access,
      increment: false,
      logUsage: true,
      used,
      limit: null,
    })
  }
  const usedCount = Math.max(0, Number(used) || 0)
  const remaining = Math.max(0, limit - usedCount)
  if (usedCount >= limit) {
    const lift = minTierForQuota(kind, limit + 1)
    return denial(402, 'quota_exceeded',
      name + ' includes ' + limit + ' ' + kindLabel(kind) + ' videos per month. Upgrade to ' +
      planDisplayName(lift) + ' (' + formatQuotaLabel(quotaLimit(lift, kind)) + ') to continue.',
      {
        limit,
        used,
        remaining: 0,
        kind,
        tier: plan.access.tier,
        requiredTier: lift,
      })
  }
  return allow({
    access: plan.access,
    increment: true,
    logUsage: true,
    used,
    limit,
    remaining,
  })
}

export function evaluateLength({ user, durationSeconds, env } = {}) {
  const plan = evaluatePlan(user, env)
  if (!plan.ok) return plan
  const seconds = Number(durationSeconds)
  // No plan makes anything longer, so there is nothing to upgrade to. Older plans have this limit too.
  if (seconds > MAX_VIDEO_SECONDS) {
    return denial(400, 'length_exceeded',
      'Videos can be up to ' + formatMinutes(MAX_VIDEO_SECONDS) + '. Pick a shorter length.',
      { capSeconds: MAX_VIDEO_SECONDS, requestedSeconds: seconds, tier: plan.access.tier })
  }
  if (plan.legacy) return plan
  const cap = plan.access.entitlements.max_video_length_seconds
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return denial(400, 'invalid_duration', 'A video duration is required.')
  }
  if (seconds > cap) {
    const lift = minTierForLength(seconds)
    const liftLabel = lift ? planDisplayName(lift) + ' (' + formatMinutes(ENTITLEMENTS[lift].max_video_length_seconds) + ')' : 'a higher plan'
    return denial(403, 'length_exceeded',
      planDisplayName(plan.access.tier) + ' allows videos up to ' + formatMinutes(cap) +
      '. This request is ' + formatMinutes(seconds) + '. Upgrade to ' + liftLabel + ' to continue.',
      {
        capSeconds: cap,
        requestedSeconds: seconds,
        tier: plan.access.tier,
        requiredTier: lift,
      })
  }
  return allow({ access: plan.access, capSeconds: cap, requestedSeconds: seconds, logUsage: false })
}

function minTierForCredits(needed) {
  const want = Math.max(0, Number(needed) || 0)
  for (const tier of TIERS) {
    const n = Number(ENTITLEMENTS[tier].studio_credits_per_month) || 0
    if (n >= want) return tier
  }
  return 'agency'
}

/**
 * The one credit balance: videos, scenes, animation, images.
 * `carry` is last month's rollover. `need` (at least the charge) is what must be
 * available, so a whole video can be refused before anything is spent.
 */
export function evaluateStudioCredits({ user, cost, used = 0, carry = 0, need = 0, env } = {}) {
  const plan = evaluatePlan(user, env)
  if (!plan.ok) return plan
  const charge = Math.max(1, Math.ceil(Number(cost) || 0))
  const monthly = plan.legacy
    ? ENTITLEMENTS.plus.studio_credits_per_month
    : Number(plan.access.entitlements?.studio_credits_per_month) || 0
  const limit = monthly + Math.max(0, Math.floor(Number(carry) || 0))
  const name = planDisplayName(plan.access?.tier || 'plus')
  const usedCount = Math.max(0, Math.floor(Number(used) || 0))
  const remaining = Math.max(0, limit - usedCount)
  const needed = Math.max(charge, Math.ceil(Number(need) || 0))
  if (needed > remaining) {
    const lift = minTierForCredits(usedCount + needed)
    const canUpgrade = lift && lift !== plan.access?.tier && (Number(ENTITLEMENTS[lift]?.studio_credits_per_month) || 0) > monthly
    const wait = ' They refill on your billing anniversary.'
    const what = needed > charge ? 'This video needs ' : 'This costs '
    const message = remaining <= 0
      ? (name + ' includes ' + monthly + ' credits a month, and they are used up.' +
        (canUpgrade ? ' Upgrade to ' + planDisplayName(lift) + ' (' + ENTITLEMENTS[lift].studio_credits_per_month + ' a month) to continue.' : wait))
      : (what + needed + ' credits. You have ' + remaining + ' left.' +
        (canUpgrade ? ' Upgrade to ' + planDisplayName(lift) + ' for more credits.' : wait))
    return denial(402, 'credits_exhausted', message, {
      limit,
      used: usedCount,
      remaining,
      charge,
      need: needed,
      tier: plan.access?.tier,
      requiredTier: canUpgrade ? lift : undefined,
    })
  }
  return allow({
    access: plan.access,
    legacy: !!plan.legacy,
    increment: true,
    charge,
    used: usedCount,
    limit,
    remaining: remaining - charge,
  })
}

export function evaluateFeature({ user, feature, env } = {}) {
  const plan = evaluatePlan(user, env)
  if (!plan.ok) return plan
  if (plan.legacy) return plan
  if (!GATED_FEATURES.includes(feature)) {
    return allow({ access: plan.access, feature, gated: false })
  }
  if (plan.access.entitlements[feature]) {
    return allow({ access: plan.access, feature, gated: true })
  }
  const lift = minTierForFeature(feature)
  return denial(403, 'feature_locked',
    planDisplayName(plan.access.tier) + ' does not include this feature. Upgrade to ' +
    planDisplayName(lift) + ' to continue.',
    {
      feature,
      tier: plan.access.tier,
      requiredTier: lift,
    })
}

export function toHttp(result) {
  if (result.ok) return { status: 200, body: { ok: true } }
  return {
    status: result.status,
    body: {
      ok: false,
      error: result.code,
      message: result.message,
      requiredTier: result.requiredTier || undefined,
      limit: result.limit,
      used: result.used,
      remaining: result.remaining,
      charge: result.charge,
      need: result.need,
      kind: result.kind,
      capSeconds: result.capSeconds,
      feature: result.feature,
    },
  }
}

/** Express-style helper: call next() or send the denial. */
export function sendDenial(res, result) {
  const http = toHttp(result)
  return res.status(http.status).json(http.body)
}

/** Faceless render gate: length + per-type quota, before compute. */
export function evaluateGeneration({ user, durationSeconds, used = 0, kind, env } = {}) {
  const resolvedKind = kind || generationKindFromSeconds(durationSeconds)
  const length = evaluateLength({ user, durationSeconds, env })
  if (!length.ok) return length
  if (!resolvedKind) {
    return denial(400, 'invalid_kind', 'Could not tell if this is a long-form or short-form video.')
  }
  const quota = evaluateQuota({ user, kind: resolvedKind, used, env })
  if (!quota.ok) return quota
  return allow({
    ...quota,
    kind: resolvedKind,
    capSeconds: length.capSeconds,
    requestedSeconds: length.requestedSeconds,
  })
}
