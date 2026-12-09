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
  { id: 'education', name: 'Education', image: 'collage', angle: 'explainer', captions: 'karaoke_box', placeholder: 'Channel about how physics shapes everyday life', styles: ['collage', 'bold_stick', 'stickman_cartoon', 'paint_stick', 'flat', '3d'] },
  { id: 'history', name: 'History', image: 'watercolor', angle: 'story', captions: 'elegant', placeholder: 'Channel about how ordinary people lived in ancient Rome', styles: ['watercolor', 'paper_diorama', 'mannequin', 'collage', 'story_stick', 'dark_fantasy'] },
  { id: 'storytelling', name: 'Storytelling', image: 'dark_fantasy', angle: 'story', captions: 'majestic', placeholder: 'Channel about the rise and fall of famous companies', styles: ['dark_fantasy', 'mannequin', 'comic', 'grim_fantasy', 'watercolor', 'stickman_cartoon'] },
  { id: 'mystery', name: 'Mystery', image: 'mannequin', angle: 'story', captions: 'red_highlight', placeholder: 'Channel about famous heists and unsolved cases', styles: ['mannequin', 'collage', 'dark_fantasy', 'comic', 'grim_fantasy', 'paper_diorama'] },
  { id: 'documentary', name: 'Documentary', image: 'collage', angle: 'explainer', captions: 'sleek', placeholder: 'Channel about the engineering behind megaprojects', styles: ['collage', 'mannequin', 'paper_diorama', 'watercolor', 'flat', 'pencil'] },
  { id: 'kids', name: 'Kids', image: '3d', angle: 'explainer', captions: 'beast_word', placeholder: 'Channel about animals and how they live', styles: ['3d', 'kids_book', 'clay', 'cutout', 'flat', 'stickman_cartoon'] },
]
export const genreById = (id) => GENRES.find((g) => g.id === id) || null

/** Ready-made channel ideas for each genre: "Let agent choose" when the YouTube ranking isn't in yet. */
export const GENRE_IDEAS = {
  education: ['Channel that explains how everyday things really work', 'Channel about the psychology behind everyday habits', 'Channel explaining how money, banks and the economy actually work', 'Channel about the science of the human body', 'Channel about how giant engineering projects get built'],
  history: ['Channel about how ordinary people lived in ancient Rome', 'Channel about the strangest events in medieval history', 'Channel about the rise and fall of great empires', 'Channel about the battles that changed history', 'Channel about forgotten civilisations and what happened to them'],
  documentary: ['Channel about the events that shaped the 20th century', 'Channel about the space race and the people behind it', 'Channel about the Great Depression and how people survived it', 'Channel about famous ships, wrecks and voyages', 'Channel about the wars that redrew the map'],
  kids: ['Channel about animals and how they live', 'Channel that teaches numbers and letters with fun characters', 'Channel with gentle bedtime stories', 'Channel that answers the questions kids always ask', 'Channel about dinosaurs for curious kids'],
  storytelling: ['Channel about the rise and fall of famous companies', 'Channel retelling Greek myths as epic stories', 'Channel with dark fantasy tales told like epics', 'Channel about the lives of history\'s most ruthless rulers', 'Channel telling true survival stories'],
  mystery: ['Channel about famous heists and unsolved cases', 'Channel about the strangest disappearances in history', 'Channel about cold cases that were finally solved', 'Channel about the greatest con artists of all time', 'Channel about mysteries science still can’t explain'],
}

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
      return `${hi}I'm your Manager. I run the team of agents that makes your videos. Let's set up your channel first, then making a video is one message. Pick a genre and tell me what the channel is about.`
    case 'episode':
      return niche
        ? `Here's your channel: ${niche}. What should the first episode be about? Pick one or write your own.`
        : 'What should the first episode be about? Pick one or write your own.'
    case 'niche':
      return `${hi}I'm your Manager. What's your channel about?`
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
  history: ['watercolor', 'paper_diorama', 'mannequin', 'collage', 'story_stick', 'dark_fantasy'],
  military: ['mannequin', 'paper_diorama', 'watercolor', 'collage', 'story_stick', 'comic'],
  business: ['collage', 'stickman_cartoon', 'bold_stick', 'mannequin', 'flat', 'pencil'],
  psychology: ['collage', 'bold_stick', 'stickman_cartoon', 'pencil', 'flat', 'cutout'],
  space: ['flat', 'paint_stick', '3d', 'collage', 'paper_diorama', 'stickman_cartoon'],
  philosophy: ['watercolor', 'dark_fantasy', 'collage', 'pencil', 'stickman_cartoon', 'mannequin'],
  crime: ['mannequin', 'collage', 'dark_fantasy', 'paper_diorama', 'comic', 'grim_fantasy'],
  tech: ['3d', 'flat', 'collage', 'stickman_cartoon', 'paint_stick', 'pencil'],
  finance: ['stickman_cartoon', 'bold_stick', 'collage', 'pencil', 'flat', 'paper_diorama'],
  health: ['flat', '3d', 'bold_stick', 'pencil', 'stickman_cartoon', 'collage'],
  geography: ['paper_diorama', 'flat', 'collage', 'watercolor', 'stickman_cartoon', 'mannequin'],
}
const DEFAULT_STYLES = ['collage', 'stickman_cartoon', 'dark_fantasy', 'paper_diorama', 'pencil', 'mannequin']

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
