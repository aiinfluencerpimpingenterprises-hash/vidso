/**
 * Channel setup that the Manager runs in the Agents chat right after signup:
 * niche, art style, narrator, captions and video defaults, one question at a
 * time. The answers become the user's first brand profile, so afterwards a
 * single message ("make a video about X") is enough.
 *
 * Pure helpers only (tested); the chat in agents-chat.js renders the steps.
 */

import { visualStyleById } from './visual-styles.js'

export const SETUP_STEPS = ['genre', 'episode', 'style', 'voice', 'captions', 'video']

/**
 * The genre is the first question (like Higgsfield's Faceless Studio): it sets
 * the art styles offered first, the script angle and the caption style.
 */
export const GENRES = [
  { id: 'education', name: 'Education', image: 'flat', angle: 'explainer', captions: 'karaoke', placeholder: 'Channel about how physics shapes everyday life', styles: ['flat', 'stickman_cartoon', 'flat_whiteboard', 'stick', 'cartoon', 'chalkboard'] },
  { id: 'history', name: 'History', image: 'oil', angle: 'story', captions: 'cinematic', placeholder: 'Channel about how ordinary people lived in ancient Rome', styles: ['stickman_cartoon', 'map', 'oil', 'archive', 'cartoon', 'anamorphic'] },
  { id: 'storytelling', name: 'Storytelling', image: 'cartoon', angle: 'story', captions: 'bold', placeholder: 'Channel about the rise and fall of famous companies', styles: ['cartoon', 'anamorphic', 'stickman_cartoon', 'oil', 'unreal', 'flat'] },
  { id: 'mystery', name: 'Mystery', image: 'anamorphic', angle: 'story', captions: 'neon', placeholder: 'Channel about famous heists and unsolved cases', styles: ['anamorphic', 'archive', 'unreal', 'map', 'cartoon', 'stickman_cartoon'] },
  { id: 'documentary', name: 'Documentary', image: 'archive', angle: 'explainer', captions: 'cinematic', placeholder: 'Channel about the engineering behind megaprojects', styles: ['archive', 'anamorphic', 'map', 'unreal', 'cosmic', 'flat'] },
  { id: 'kids', name: 'Kids', image: 'cartoon', angle: 'explainer', captions: 'kids', placeholder: 'Channel about animals and how they live', styles: ['cartoon', 'stickman_cartoon', 'flat', 'stick', 'flat_whiteboard', 'chalkboard'] },
]
export const genreById = (id) => GENRES.find((g) => g.id === id) || null

/** Channel name and first topics to use when the channel agent is unavailable. */
export function fallbackChannel({ about = '', ideas = [] } = {}) {
  // "Channel about unsolved heists explained" -> "unsolved heists": the topic itself, ready to sit mid-sentence.
  let subject = String(about || '')
    .replace(/^\s*(a\s+)?(youtube\s+)?channel\s+(that\s+)?(about|on|for|explaining|explains|covering|telling|retelling|with)\s+/i, '')
    .replace(/[.!?]+$/, '')
    .replace(/,?\s+(explained|for beginners)$/i, '')
    .trim()
  // Lower-case a capitalised first word (not names or acronyms like "NASA" or "Rome").
  if (/^(How|Why|What|When|Where|Who|The|A|An|Famous|Unsolved|Strange|Strangest|Dark|True|Ancient|Great|Everyday|Lost|Forgotten|Biggest|Best|Weird|Real|Hidden|Secret|Mysterious|Creepy|Epic|Deadly|Rich|Smart|Simple|Daily)\b/.test(subject)) subject = subject[0].toLowerCase() + subject.slice(1)
  const words = subject.split(/\s+/).filter((w) => w.length > 2 && !/^(the|and|for|with|about|how|why|what|that|their|explained|behind|into|from|really|work|works|they|were|was|pulled|off|its|of|in|on)$/i.test(w)).slice(0, 2)
  const name = words.length ? words.map((w) => (/^[A-Z0-9]{2,}$/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ') + (words.length === 1 ? ' Explained' : '') : 'My Channel'
  const cap = subject ? subject[0].toUpperCase() + subject.slice(1) : ''
  const topics = ideas.length ? ideas.slice(0, 4) : (subject ? [
    `What nobody tells you about ${subject}`,
    `The strangest story about ${subject}`,
    /explain/i.test(about) ? `${cap}: the full story` : `${cap}, explained from the start`,
    `The biggest myths about ${subject}`,
  ] : [])
  return { name, topics }
}

/** What the Manager says when it asks each question. */
export function setupQuestion(step, { name = '', niche = '' } = {}) {
  const hi = name ? `Hi ${name}! ` : 'Hi! '
  switch (step) {
    case 'genre':
      return `${hi}I'm Otto. I run the team of agents that makes your videos. Let's set up your channel first, then making a video is one message. Pick a genre and tell me what the channel is about.`
    case 'episode':
      return niche
        ? `Here's your channel: ${niche}. What should the first episode be about? Pick one or write your own.`
        : 'What should the first episode be about? Pick one or write your own.'
    case 'niche':
      return `${hi}I'm Otto. What's your channel about?`
    case 'style':
      return `What should your videos look like? Every scene is drawn by AI in one style, so the channel looks like one series. These suit ${niche || 'your genre'}:`
    case 'voice':
      return 'Who narrates? Press play to hear each voice.'
    case 'captions':
      return 'How should the captions look? They are burned into the video, about four words at a time.'
    case 'video':
      return 'Last one: how long should a video be, and for which screen?'
    default:
      return ''
  }
}

/** Six art styles that suit a niche, best first. */
const NICHE_STYLES = {
  // What small, new channels in each niche are breaking out with (Nov 2026 check of 430 breakout videos),
  // then close alternatives from the looks we offer.
  history: ['stickman_cartoon', 'map', 'oil', 'archive', 'cartoon', 'anamorphic'],
  military: ['stickman_cartoon', 'map', 'unreal', 'archive', 'anamorphic', 'cartoon'],
  business: ['anamorphic', 'archive', 'stickman_cartoon', 'flat', 'cartoon', 'unreal'],
  psychology: ['cartoon', 'stickman_cartoon', 'flat_whiteboard', 'flat', 'stick', 'chalkboard'],
  space: ['cosmic', 'flat', 'unreal', 'anamorphic', 'cartoon', 'stickman_cartoon'],
  philosophy: ['oil', 'stickman_cartoon', 'cartoon', 'anamorphic', 'archive', 'stick'],
  crime: ['archive', 'anamorphic', 'unreal', 'map', 'cartoon', 'stickman_cartoon'],
  tech: ['unreal', 'flat', 'anamorphic', 'archive', 'stickman_cartoon', 'cartoon'],
  finance: ['stickman_cartoon', 'stick', 'flat_whiteboard', 'flat', 'archive', 'cartoon'],
  health: ['unreal', 'chalkboard', 'flat_whiteboard', 'cartoon', 'flat', 'stickman_cartoon'],
  geography: ['map', 'stickman_cartoon', 'flat', 'archive', 'anamorphic', 'cosmic'],
}
const DEFAULT_STYLES = ['stickman_cartoon', 'cartoon', 'anamorphic', 'flat', 'archive', 'stick']

export function stylesForNiche(nicheId) {
  const ids = (NICHE_STYLES[nicheId] || DEFAULT_STYLES).filter((id) => visualStyleById(id))
  return ids.length ? ids : DEFAULT_STYLES
}

/** Narrators to show first: voices with a preview, then the rest; at most `n`. */
export function pickVoices(voices = [], n = 6) {
  const withPreview = voices.filter((v) => v.preview)
  return [...withPreview, ...voices.filter((v) => !v.preview)].slice(0, n)
}

/** The setup answers as a brand profile (the caller normalizes it). */
export function profileFromSetup(answers = {}, nicheName = '') {
  const g = genreById(answers.genre)
  return {
    name: (answers.channelName || (nicheName ? nicheName + ' channel' : 'My channel')).slice(0, 40),
    niche: answers.niche || '',
    visualStyle: answers.style || 'stickman_cartoon',
    voiceId: answers.voiceId || '',
    voiceLabel: answers.voiceLabel || '',
    captions: answers.captions || g?.captions || '',
    durationId: answers.durationId || 'long_600',
    aspect: answers.aspect === '9:16' ? '9:16' : '16:9',
    angle: g?.angle || 'auto',
    visualMode: 'cheapest',
    scenePace: 'normal',
  }
}
