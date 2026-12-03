// Prices and comparison-row copy. Tier LIMITS live in lib/entitlements.js —
// this file must derive quotas and feature flags from that object so marketing
// cards and server enforcement cannot drift.

import {
  ENTITLEMENTS,
  SUPPORT,
  TIERS,
  formatMinutes,
  VIDEO_CREDITS_PER_MINUTE,
  STILL_CREDITS_PER_MINUTE,
  SCENE_PICTURE_CREDITS,
  stillVideoCredits,
  stillCreditsPerMinute,
  stillPictureCredits,
  planDisplayName,
} from './entitlements.js'
import { VISUAL_STYLES, SCENE_PACES, FOOTAGE_SCENE_SECONDS, footageMaxDrawn } from './visual-styles.js'
import { filmRefCount, filmShotCount } from './film.js'

export { TIERS, ENTITLEMENTS }

export const MONTHLY = { plus: 49, pro: 99, studio: 249, agency: 599 }
export const ANNUAL_PER_MONTH = { plus: 39, pro: 79, studio: 199, agency: 479 }

/** Tiers whose discounted plan bills every 3 months instead of yearly (no yearly Whop plan yet). */
export const LONG_CYCLE = { agency: 'quarterly' }

/** Months in the discounted billing period: 12, or 3 for quarterly tiers. */
export function longCycleMonths(tier) {
  return LONG_CYCLE[tier] === 'quarterly' ? 3 : 12
}

/** "Billed annually", or "Billed every 3 months" for quarterly tiers. */
export function longCycleLabel(tier) {
  return LONG_CYCLE[tier] === 'quarterly' ? 'Billed every 3 months' : 'Billed annually'
}

export const CHECKOUT_KEY = {
  plus: 'starter',
  pro: 'creator',
  studio: 'business',
  agency: 'agency',
}

/** Bought on top of a plan. Hidden until its Whop plan ID is configured (lib/whop-map.js). */
export const ADDONS = {
  extra_channel: { id: 'extra_channel', name: 'Extra channel', monthly: 15, note: 'One more channel for the Manager to run' },
}

export function billedYearly(tier) {
  return ANNUAL_PER_MONTH[tier] * 12
}

export function annualSavings(tier) {
  return Math.round(MONTHLY[tier] * 12 - billedYearly(tier))
}

export function formatPrice(amount) {
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2)
}

export function formatSavingsUsd(amount) {
  return '$' + Math.round(amount).toLocaleString('en-US')
}

export function isAnnualCycle(cycle) {
  return cycle === 'annual' || cycle === 'yearly'
}

export function popularTier(cycle) {
  void cycle
  return 'pro'
}

function each(fn) {
  return Object.fromEntries(TIERS.map((t) => [t, fn(ENTITLEMENTS[t], t)]))
}

function supportLabel(value) {
  return value === SUPPORT.priority ? 'Priority' : 'Email'
}

const TAGLINES = {
  plus: 'The essentials to start creating',
  pro: 'For creators serious about monetizing',
  studio: 'For running several channels',
  agency: 'For agencies and channel networks',
}

/** About how many 10-minute videos a month of still-image scenes. */
export function tenMinuteVideos(tier) {
  return Math.floor(ENTITLEMENTS[tier].studio_credits_per_month / stillVideoCredits(600, tier))
}

/** About how many still minutes a month: each minute's credits plus its scene pictures (one every 7 seconds). */
export function minutesOfVideo(tier) {
  return Math.floor(ENTITLEMENTS[tier].studio_credits_per_month / stillCreditsPerMinute(tier))
}

// A 30 second Short: 1 credit for its script, voice and render, plus 8 scenes (one every 4 seconds), each a 4-credit
// picture, and an 8-credit clip when animated. Kept here, like the animated minute below, because studio-credits.js
// imports this file; tests/entitlements.test.mjs checks it against what is charged.
const SHORT_SCENES = Math.round(30 / SCENE_PACES[0].seconds)
const SHORT_STILL_CREDITS = 1 + SHORT_SCENES * SCENE_PICTURE_CREDITS
const SHORT_ANIMATED_CREDITS = 1 + SHORT_SCENES * (8 + SCENE_PICTURE_CREDITS)
/** A plan whose cards lead with Shorts: it can't make a 10-minute video. Its longest video, in whole minutes. */
export const shortsFirst = (tier) => tenMinuteVideos(tier) === 0
export const longestMinutes = (tier) => Math.floor(ENTITLEMENTS[tier].max_video_length_seconds / 60)
export const thirtySecondShorts = (tier, animated = false) => Math.floor(ENTITLEMENTS[tier].studio_credits_per_month / (animated ? SHORT_ANIMATED_CREDITS : SHORT_STILL_CREDITS))

export const PLANS = Object.fromEntries(TIERS.map((tier) => [tier, {
  id: tier,
  name: planDisplayName(tier),
  tagline: TAGLINES[tier],
  cta: 'Get ' + planDisplayName(tier) + ' →',
  credits: ENTITLEMENTS[tier].studio_credits_per_month.toLocaleString('en-US') + ' / month',
  minutes: minutesOfVideo(tier).toLocaleString('en-US') + ' min',
  tenMinute: tenMinuteVideos(tier),
  highlightQuota: tier === 'studio' || tier === 'agency',
  shortsFirst: shortsFirst(tier),
  longest: longestMinutes(tier),
  shortsStill: thirtySecondShorts(tier),
  shortsAnimated: thirtySecondShorts(tier, true),
}]))

// A minute, plus its shots' clips (8 credits each) and pictures (4 each), plus a 10 minute video's references
// shared over its minutes. Kept here because studio-credits.js imports this file (through
// whop-map.js); tests/entitlements.test.mjs checks it against what is charged.
const ANIMATED_CREDITS_PER_MINUTE = VIDEO_CREDITS_PER_MINUTE + filmShotCount(60) * (8 + 4) + (filmRefCount(600) * 4) / 10

/** About how many minutes a month with every scene animated (at the normal pace). */
export function animatedMinutes(tier) {
  return Math.floor(ENTITLEMENTS[tier].studio_credits_per_month / ANIMATED_CREDITS_PER_MINUTE)
}

/**
 * About how many 10-minute documentaries a month (lib/documentary.js): the minutes, plus a drawn picture for
 * at most one shot in three (real footage is free), at the plan's still-picture price. As estimateVideoCredits.
 */
export function documentaries(tier) {
  const shots = Math.round(600 / FOOTAGE_SCENE_SECONDS)
  return Math.floor(ENTITLEMENTS[tier].studio_credits_per_month / (10 * VIDEO_CREDITS_PER_MINUTE + footageMaxDrawn(shots) * stillPictureCredits(tier)))
}

/** About how many fully animated 5-minute long-form videos a month (the cards count videos, not minutes). */
export function animatedFiveMinute(tier) {
  return Math.floor(animatedMinutes(tier) / 5)
}

// Only what people can find and use in the app today. Anything the app doesn't do yet stays off the cards.
export const FEATURE_ROWS = [
  { type: 'value', label: '30-sec Shorts a month', ...each((_, t) => 'about ' + thirtySecondShorts(t) + ' Shorts') },
  { type: 'value', label: '10-min still videos a month', ...each((_, t) => (shortsFirst(t) ? 'or one long-form video up to ' + longestMinutes(t) + ' min' : 'about ' + tenMinuteVideos(t) + ' long-form video' + (tenMinuteVideos(t) === 1 ? '' : 's'))) },
  { type: 'value', label: 'Or fully animated video', ...each((_, t) => (shortsFirst(t) ? 'about ' + thirtySecondShorts(t, true) + ' Shorts (30 sec)' : animatedFiveMinute(t) ? 'about ' + animatedFiveMinute(t) + ' long-form (5 min)' : 'about ' + thirtySecondShorts(t, true) + ' Shorts (30 sec)')) },
  { type: 'value', label: 'Or documentaries from real footage', ...each((_, t) => 'about ' + documentaries(t) + ' (10 min)') },
  { type: 'value', label: 'Max video length', ...each((e) => formatMinutes(e.max_video_length_seconds)) },
  { type: 'value', label: 'Channels', ...each((e) => String(e.channels)) },
  {
    type: 'value',
    label: 'Support',
    ...each((e) => supportLabel(e.support_tier)),
    included: each((e) => e.support_tier === SUPPORT.priority),
  },
  { type: 'check', label: 'Script, voiceover, AI scenes and captions', ...each(() => true) },
  { type: 'check', label: VISUAL_STYLES.length + ' proven visual styles', ...each(() => true) },
  { type: 'check', label: 'Still or animated videos', ...each(() => true) },
  { type: 'check', label: 'AI narrators you can hear first', ...each(() => true) },
  { type: 'check', label: 'Episode ideas for your channel', ...each(() => true) },
  { type: 'check', label: 'AI script, or upload your own', ...each(() => true) },
  { type: 'check', label: 'Model your channel on one you like', ...each(() => true) },
  { type: 'check', label: 'Shorts from 15 seconds', ...each(() => true) },
  { type: 'check', label: 'Wide 16:9 and vertical 9:16 videos', ...each(() => true) },
  { type: 'check', label: 'A thumbnail for your video', ...each(() => true) },
  { type: 'check', label: 'Unused credits roll over a month', ...each(() => true) },
  { type: 'check', label: 'Commercial usage rights', ...each(() => true) },
]

export function rowIncluded(row, tier) {
  if (row.type === 'check') return !!row[tier]
  if (row.included) return !!row.included[tier]
  return true
}

export const TRUST_LINE = 'Cancel anytime. Unused credits roll over a month.'

export function planView(tier) {
  const plan = PLANS[tier]
  return {
    ...plan,
    monthly: MONTHLY[tier],
    annualPerMonth: ANNUAL_PER_MONTH[tier],
    billedYearly: billedYearly(tier),
    annualSavings: annualSavings(tier),
    // Matches the billing line under it: quarterly tiers say what each 3-month bill saves.
    savingsLabel: LONG_CYCLE[tier] === 'quarterly'
      ? 'Save ' + formatSavingsUsd(Math.round(annualSavings(tier) / 4)) + ' every 3 months'
      : 'Save ' + formatSavingsUsd(annualSavings(tier)) + ' a year',
    animated: animatedMinutes(tier),
    animatedFive: animatedFiveMinute(tier),
    documentaries: documentaries(tier),
    // Rounded down, so a card never claims more than it saves.
    percentOff: Math.floor((1 - ANNUAL_PER_MONTH[tier] / MONTHLY[tier]) * 100),
    // What is really charged each time, e.g. "$468 billed yearly" (the Whop price).
    billedLabel: formatSavingsUsd(ANNUAL_PER_MONTH[tier] * longCycleMonths(tier)) + (LONG_CYCLE[tier] === 'quarterly' ? ' billed every 3 months' : ' billed yearly'),
    checkoutKey: CHECKOUT_KEY[tier],
  }
}

export function allPlanViews() {
  return TIERS.map(planView)
}

export function jsonLdOffers() {
  return TIERS.map((tier) => {
    const p = planView(tier)
    return {
      '@type': 'Offer',
      name: p.name,
      price: formatPrice(p.annualPerMonth),
      priceCurrency: 'USD',
      priceValidUntil: '2027-12-31',
      description:
        p.name + ' plan: $' + formatPrice(p.annualPerMonth) + '/mo ' + longCycleLabel(tier).toLowerCase() + ' ($' + formatPrice(p.monthly) +
        '/mo monthly). ' + ENTITLEMENTS[tier].studio_credits_per_month + ' credits a month, about ' +
        minutesOfVideo(tier) + ' minutes of video.',
    }
  })
}
