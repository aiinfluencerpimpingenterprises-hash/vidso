/**
 * Otto's first-run setup: one simple question per screen, then the channel, then the plans.
 *
 * Pure data and helpers only (tested in tests/otto-setup.test.mjs); lib/channel-creator.js draws the
 * screens. `c` below is the channel creator's draft of the new channel.
 */
import { rankedNiches, nicheById, PAY } from './niches.js'
import { stylesForNiche, genreById, GENRES } from './onboarding.js'
import { visualStyleById, visualModeById, VISUAL_MODES } from './visual-styles.js'
import { estimateVideoCredits } from './studio-credits.js'
import { ENTITLEMENTS } from './entitlements.js'

/** What the user wants. "earn" puts the best-paying niches first; "grow" asks for their channel link. */
export const GOALS = [
  { id: 'start', name: 'Start a new channel', note: 'From zero. Otto names it and plans the first video.' },
  { id: 'grow', name: 'Grow a channel I already have', note: 'Otto can read your channel and work from it.' },
  { id: 'earn', name: 'Make money from YouTube', note: 'Niches advertisers pay more for come first.' },
  { id: 'clients', name: 'Make videos for clients', note: 'Set up the first client channel now.' },
]
export const goalById = (id) => GOALS.find((g) => g.id === id) || null

/**
 * The questions this person gets, in order. `c.known` says how Otto already knows what the channel is
 * about ('landing' = typed on the landing page, 'link' = read from their channel), so it isn't asked again.
 */
export function ottoSteps(c = {}) {
  return [
    'goal',
    c.goal === 'grow' && c.known !== 'landing' ? 'link' : '',
    c.known ? '' : 'niche',
    'style', 'quality', 'length', 'voice', 'captions',
  ].filter(Boolean)
}

/** Niche answers: best overall first, or strictly best-paying first for someone here to earn. */
export function ottoNiches(goal = '') {
  const w = { high: 0, mid: 1, low: 2 }
  const list = rankedNiches()
  const sorted = goal === 'earn' ? [...list].sort((a, b) => w[a.pay] - w[b.pay]) : list
  return sorted.map((n) => ({ id: n.id, name: n.name, note: PAY[n.pay]?.label || '' }))
}

/** Six art styles that suit what the channel is about, best first. */
export function ottoStyles(c = {}) {
  const ids = nicheById(c.nicheId) ? stylesForNiche(c.nicheId) : (genreById(c.genre) || GENRES[0]).styles
  return ids.map(visualStyleById).filter(Boolean)
}

const QUALITY = {
  cheapest: 'AI pictures with smooth camera moves.',
  balanced: 'Every third scene is a moving AI clip.',
  cinematic: 'Every scene is a moving AI clip.',
}
/** Credits one video uses, the same estimate that is checked before a video starts. */
export const videoCost = ({ seconds = 600, mode = 'cheapest', pace = 'normal', character = false } = {}) =>
  estimateVideoCredits({ seconds, mode, pace, character }).total

/** Quality answers with what a 10-minute video costs at each. */
export function ottoQualities({ pace = 'normal' } = {}) {
  return VISUAL_MODES.map((m) => ({ id: m.id, name: m.name, note: QUALITY[m.id] || m.note, credits: videoCost({ seconds: 600, mode: m.id, pace }) }))
}

/** The smallest plan that makes one video this long with its monthly credits. */
export function planForVideo({ seconds = 600, credits = 0 } = {}) {
  const tiers = ['plus', 'pro', 'studio']
  return tiers.find((t) => ENTITLEMENTS[t].max_video_length_seconds >= seconds && ENTITLEMENTS[t].studio_credits_per_month >= credits) || tiers[tiers.length - 1]
}

/** A first name worth greeting someone by: not the start of their email, a username or a placeholder. */
export function greetName(user) {
  const n = String(user?.name || user?.full_name || '').trim().split(/\s+/)[0]
  const local = String(user?.email || '').split('@')[0].toLowerCase()
  if (!/^[\p{L}'’-]{2,20}$/u.test(n) || /^(you|user|preview|guest|admin)$/i.test(n)) return ''
  if (n.toLowerCase() === local) return ''
  return n[0].toUpperCase() + n.slice(1)
}

/** What the channel is about, without the "Channel about" in front. */
export const aboutShort = (about = '') => String(about).trim()
  .replace(/^\s*(a\s+)?(youtube\s+)?channel\s+(about|on|for)\s+/i, '')
  .replace(/[.\s]+$/, '')

/**
 * What Otto says on a screen: `reply` reacts to the last answer (small), `ask` is the question.
 * `c.refTitle` is the channel Otto read, if any.
 */
export function ottoSays(step, c = {}, { name = '' } = {}) {
  const style = visualStyleById(c.style)?.name
  const niche = nicheById(c.nicheId)?.name
  const topic = aboutShort(c.about)
  switch (step) {
    case 'goal':
      return { reply: `Hi${name ? ' ' + name : ''}, I'm Otto. My team and I make your YouTube videos.`, ask: 'What do you want to do?' }
    case 'link':
      return { reply: 'Good, you already have a head start.', ask: 'What’s your channel’s link?' }
    case 'niche':
      return {
        reply: { start: 'A fresh start, nice.', grow: 'No problem, we’ll set it up here.', earn: 'Then the niche matters. The best-paying ones are first.', clients: 'Let’s start with one client’s channel.' }[c.goal] || '',
        ask: c.goal === 'clients' ? 'What is the channel about?' : 'What should your channel be about?',
      }
    case 'style':
      return {
        reply: c.known === 'link' ? `I read ${c.refTitle || 'your channel'}, so I know what it’s about.` : c.known === 'landing' ? `Got your idea: ${topic}.` : niche ? `${niche} it is.` : topic ? `Got it: ${topic}.` : '',
        ask: 'How should your videos look?',
      }
    case 'quality':
      return { reply: style ? `${style} will look good.` : '', ask: 'What quality do you want?' }
    case 'length':
      return { reply: c.mode === 'cheapest' ? 'That makes the most videos from your credits.' : c.mode === 'cinematic' ? 'The best look. It uses the most credits.' : 'A good mix of look and credits.', ask: 'How long should your videos be?' }
    case 'voice':
      return { reply: 'You can change the length for any video.', ask: 'Who should narrate?' }
    case 'captions':
      return { reply: 'Great voice. Last one.', ask: 'How should your captions look?' }
    case 'building':
      return { reply: 'Give me a moment.', ask: 'Setting up your channel…' }
    case 'ready':
      return { reply: 'Here’s your channel. Change anything you like.', ask: 'What should we make first?' }
    default:
      return { reply: '', ask: '' }
  }
}

/** The quality's name ("Standard"), for the summary. */
export const qualityName = (mode) => visualModeById(mode).name
