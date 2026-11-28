/**
 * Daily ideas in the browser: one batch per channel per day, shared by the
 * Agents chat (idea chips) and the Research page. The server makes them from
 * the niche's outliers (lib/ideas-agent.js) and caches them for the day too.
 *
 * Kept in memory and in localStorage under today's date, so reloading the app
 * doesn't ask again. A failed load is retried after a few minutes, not on
 * every render.
 */
import { aboutKey, ideasDay } from './ideas-agent.js'
import { RESEARCH_NICHES } from './outliers.js'

const STORE = 'tubeops_daily_ideas'
const RETRY_MS = 5 * 60 * 1000

const mem = new Map()
const listeners = new Set()
let loadedStore = false

/** True for the niches TubeOps watches outliers in (not custom niches). */
export function ideasSupported(niche) {
  return RESEARCH_NICHES.some((n) => n.id === niche)
}

/** Words that place a custom niche ("Unsolved heists explained") in a watched one. */
const NICHE_WORDS = [
  ['crime', /\b(crimes?|criminal|murders?|killers?|heists?|robber(y|ies)|cases?|detectives?|police|mysteri(es|ous)|mystery|unsolved|disappear\w*|paranormal|horror|creepy|conspirac\w*)\b/],
  ['military', /\b(war|wars|military|army|armies|soldiers?|battles?|navy|weapons?|tanks?|special forces|ww(i|ii|1|2))\b/],
  ['finance', /\b(money|finance|financial|stocks?|invest\w*|econom\w*|inflation|markets?|wealth|crypto|banks?|debt)\b/],
  ['business', /\b(business(es)?|compan(y|ies)|brands?|startups?|ceos?|corporat\w*|rise and fall|bankrupt\w*)\b/],
  ['tech', /\b(tech|technology|ai|artificial intelligence|computers?|software|robots?|gadgets?|internet|chips?)\b/],
  ['space', /\b(space|planets?|stars?|universe|galax\w*|cosmos|astronom\w*|black holes?|nasa|physics|science)\b/],
  ['psychology', /\b(psycholog\w*|mind|brain|behaviou?r|personality|emotions?|habits of)\b/],
  ['philosophy', /\b(philosoph\w*|stoic\w*|wisdom|meaning of life|nietzsche|seneca|marcus aurelius)\b/],
  ['health', /\b(health|body|fitness|diet|nutrition|sleep|workouts?|exercise|medical|diseases?)\b/],
  ['geography', /\b(geograph\w*|countr(y|ies)|maps?|borders?|cities|city|islands?)\b/],
  ['history', /\b(histor\w*|ancient|medieval|empires?|romans?|egypt\w*|vikings?|kings?|queens?|centur(y|ies))\b/],
]

/** The watched niche for a channel: its own when watched, else the first one its words point to, else "". */
export function researchNicheFor({ niche = '', name = '', about = '' } = {}) {
  if (ideasSupported(niche)) return niche
  const text = (String(name) + ' ' + String(about)).toLowerCase()
  const hit = NICHE_WORDS.find(([id, re]) => re.test(text) && ideasSupported(id))
  return hit ? hit[0] : ''
}

export function ideasKey({ niche = '', about = '', channel = '' } = {}, now = Date.now()) {
  return ideasDay(now) + ':' + niche + ':' + aboutKey(about + '|' + channel)
}

function readStore() {
  if (loadedStore) return
  loadedStore = true
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || '{}')
    for (const [k, v] of Object.entries(saved || {})) if (k.startsWith(ideasDay()) && Array.isArray(v?.ideas)) mem.set(k, { status: 'ok', ideas: v.ideas, at: v.at || 0 })
  } catch (_) {}
}

function writeStore() {
  try {
    const today = ideasDay()
    const keep = {}
    for (const [k, v] of mem) if (k.startsWith(today) && v.status === 'ok') keep[k] = { ideas: v.ideas, at: v.at }
    localStorage.setItem(STORE, JSON.stringify(keep))
  } catch (_) {}
}

/** { status: 'loading'|'ok'|'err', ideas, error } for this channel today, or null if never asked. */
export function dailyIdeasFor(ctx) {
  readStore()
  return mem.get(ideasKey(ctx)) || null
}

/** The topics only (strings), for idea chips. */
export function dailyTopics(ctx) {
  const e = dailyIdeasFor(ctx)
  return e?.status === 'ok' ? e.ideas.map((i) => i.topic) : []
}

/** The idea behind a topic, for its tooltip. */
export function dailyIdeaByTopic(ctx, topic) {
  const e = dailyIdeasFor(ctx)
  return e?.status === 'ok' ? e.ideas.find((i) => i.topic === topic) || null : null
}

/** "Body-habit timelines are breaking out · from “Plank 2 Minutes…” (49× on PhysiqueLab)". */
export function ideaNote(idea) {
  if (!idea) return ''
  const from = idea.from ? `from “${idea.from.title}” (${idea.from.score}× on ${idea.from.channel})` : ''
  return [idea.why, from].filter(Boolean).join(' · ')
}

export function onDailyIdeas(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

function notify() {
  for (const fn of listeners) { try { fn() } catch (_) {} }
}

/**
 * Ask for today's ideas once (no-op when they are loaded, loading, or failed
 * a moment ago). `fetcher` is window.fvDailyIdeas in the app.
 */
export async function loadDailyIdeas(ctx, { fetcher = (typeof window !== 'undefined' ? window.fvDailyIdeas : null), now = Date.now() } = {}) {
  if (!ctx?.niche || !ideasSupported(ctx.niche) || typeof fetcher !== 'function') return null
  readStore()
  const key = ideasKey(ctx, now)
  const have = mem.get(key)
  if (have && (have.status !== 'err' || now - have.at < RETRY_MS)) return have
  mem.set(key, { status: 'loading', ideas: [], at: now })
  notify()
  try {
    const out = await fetcher({ niche: ctx.niche, about: ctx.about || '', channel: ctx.channel || '' })
    const ideas = Array.isArray(out?.ideas) ? out.ideas.filter((i) => i && typeof i.topic === 'string') : []
    mem.set(key, ideas.length ? { status: 'ok', ideas, at: now } : { status: 'err', ideas: [], error: 'No ideas came back.', at: now })
  } catch (e) {
    mem.set(key, { status: 'err', ideas: [], error: e?.message || 'Could not load ideas.', at: now })
  }
  writeStore()
  notify()
  return mem.get(key)
}

export const _dailyIdeasInternals = { mem, reset: () => { mem.clear(); loadedStore = false; listeners.clear() } }
