/**
 * What each kind of channel sounds and looks like by default: the narrator to
 * suggest, how that voice is set (stability, style, speed), the caption look,
 * the camera move for animated scenes, and the art styles to lead with.
 *
 * From a 2025-2026 look at successful faceless channels per genre (ElevenLabs'
 * faceless-channel voice guides and default-voice table, vidIQ, channel case
 * studies). Voices are matched by name first, then by their ElevenLabs labels
 * (description, accent, gender, use case), so library voices rank too.
 */

import { VOICE_SWITCH, replacesName } from './voice-switch.js'

/** For channels that tell stories: slower, with more feeling. Measured with George reading the Pandora script:
 *  144 → 124 words a minute, and pauses between sentences 0.64 → 0.80 seconds. */
const TOLD = { stability: 0.35, similarity_boost: 0.75, style: 0.35, speed: 0.88 }

/** One entry per kind of channel. `names` are voices to try first, best first. */
export const VOICE_GROUPS = {
  mystery: {
    label: 'Mystery',
    names: ['Bill', 'Brian', 'Adam', 'Callum', 'George', 'Daniel'],
    traits: /\b(deep|dark|raspy|gravel|weathered|ominous|mysterious|husky|low|intense|dramatic|narrat)/i,
    gender: 'male',
    settings: { stability: 0.45, similarity_boost: 0.75, style: 0.15, speed: 0.92 },
    captions: 'red_highlight',
    camera: 'Very slow camera push-in with a slight drift.',
  },
  history: {
    label: 'History',
    names: ['George', 'Daniel', 'Bill', 'Brian', 'Callum', 'Adam'],
    traits: /\b(british|measured|serious|authoritative|mature|old|middle.aged|documentary|narrat|warm|deep)/i,
    gender: 'male',
    settings: { ...TOLD },
    captions: 'elegant',
    camera: 'Slow, steady sideways camera pan.',
  },
  education: {
    label: 'Education',
    names: ['Liam', 'Brian', 'Matilda', 'Chris', 'Eric', 'Will', 'Sarah'],
    traits: /\b(clear|friendly|curious|articulate|young|upbeat|confident|narrat|educat|explain)/i,
    gender: '',
    settings: { stability: 0.5, similarity_boost: 0.75, style: 0, speed: 1.0 },
    captions: 'karaoke_box',
    camera: 'Gentle, steady camera zoom in.',
  },
  psychology: {
    label: 'Psychology',
    names: ['Lily', 'Matilda', 'George', 'Charlotte', 'Alice', 'Sarah'],
    traits: /\b(warm|calm|soft|gentle|soothing|intimate|smooth|british|narrat)/i,
    gender: '',
    settings: { stability: 0.6, similarity_boost: 0.8, style: 0.1, speed: 0.95 },
    captions: 'clarity',
    camera: 'Slow, calm camera zoom in.',
  },
  finance: {
    label: 'Finance',
    names: ['Brian', 'Adam', 'Daniel', 'Eric', 'Chris', 'Roger'],
    traits: /\b(confident|trustworthy|professional|authoritative|news|crisp|deep|american|narrat)/i,
    gender: 'male',
    settings: { stability: 0.6, similarity_boost: 0.75, style: 0, speed: 1.02 },
    captions: 'bold_stroke',
    camera: 'Short camera push-in, then hold.',
  },
  story: {
    label: 'Storytelling',
    names: ['Brian', 'George', 'Adam', 'Callum', 'Charlotte', 'Lily'],
    traits: /\b(warm|storytell|narrat|engaging|expressive|deep|smooth|captivating)/i,
    gender: '',
    settings: { ...TOLD },
    captions: 'majestic',
    camera: 'Slow, smooth camera dolly forward.',
  },
  kids: {
    label: 'Kids',
    names: ['Matilda', 'Lily', 'Sarah', 'Jessica', 'Charlotte', 'Alice', 'Liam'],
    traits: /\b(bright|cheer|playful|friendly|young|sweet|upbeat|animated|child|soft|gentle)/i,
    gender: 'female',
    settings: { stability: 0.4, similarity_boost: 0.75, style: 0.3, speed: 0.92 },
    captions: 'beast_word',
    camera: 'Gentle, playful camera zoom in.',
  },
}

/** Which group a channel belongs to, from its genre first, then its niche. */
const GENRE_GROUP = { education: 'education', history: 'history', storytelling: 'story', mystery: 'mystery', documentary: 'history', kids: 'kids' }
const NICHE_GROUP = {
  crime: 'mystery', mystery: 'mystery', horror: 'mystery', paranormal: 'mystery', conspiracy: 'mystery',
  history: 'history', military: 'history', mythology: 'history', geography: 'history', war: 'history',
  psychology: 'psychology', philosophy: 'psychology', selfhelp: 'psychology', relationships: 'psychology', health: 'psychology',
  finance: 'finance', business: 'finance', tech: 'finance', crypto: 'finance', economics: 'finance', ai: 'finance',
  space: 'education', science: 'education', nature: 'education', animals: 'education', engineering: 'education',
  kids: 'kids', bedtime: 'kids',
  stories: 'story', storytelling: 'story', fantasy: 'story',
}
const NICHE_WORDS = [
  [/crime|murder|heist|unsolved|myster|horror|creepy|paranormal|scam|conspir|cult/i, 'mystery'],
  [/histor|ancient|empire|war|military|medieval|myth|rome|egypt|dynasty/i, 'history'],
  [/psych|mind|brain|philosoph|stoic|relationship|habit|mental|self/i, 'psychology'],
  [/financ|money|invest|business|stock|crypto|econom|wealth|startup|tech|ai\b/i, 'finance'],
  [/kid|child|bedtime|nursery|toddler/i, 'kids'],
  [/space|science|physics|planet|nature|animal|engineer|how .* work|explain/i, 'education'],
  [/story|stories|tale|legend|fantasy/i, 'story'],
]

export function voiceGroupFor({ genre = '', niche = '', about = '' } = {}) {
  const n = String(niche || '').toLowerCase()
  if (NICHE_GROUP[n]) return NICHE_GROUP[n]
  const text = `${niche} ${about}`
  for (const [re, g] of NICHE_WORDS) if (re.test(text)) return g
  return GENRE_GROUP[String(genre || '').toLowerCase()] || 'education'
}

export const voiceGroup = (key) => VOICE_GROUPS[key] || VOICE_GROUPS.education

/** How well a voice fits a group (higher is better). `as` is the name of the voice it replaces. */
export function voiceFit(v, key, as = '') {
  const g = voiceGroup(key)
  const name = String(as || v?.name || v?.label || '').split(/[\s·-]/)[0].trim().toLowerCase()
  const at = g.names.findIndex((n) => n.toLowerCase() === name)
  let score = at >= 0 ? 100 - at * 8 : 0
  const text = [v?.desc, v?.description, v?.category, v?.accent, v?.label, v?.use_case, v?.age].filter(Boolean).join(' ')
  const hits = text.match(new RegExp(g.traits.source, 'gi')) || []
  score += Math.min(4, hits.length) * 9
  const gender = String(v?.gender || '').toLowerCase()
  if (g.gender && gender) score += gender === g.gender ? 6 : -6
  if (!v?.preview) score -= 3
  return score
}

/** Voices sorted best first for a group; each gets `fit` (0-100ish). Stable for ties. */
export function rankVoices(voices = [], key) {
  const list = Array.isArray(voices) ? voices : []
  // A replacement voice takes its old voice's place only once the old one is no longer offered.
  const here = new Set(list.map((v) => v?.id))
  const fitOf = (v) => {
    const n = replacesName(v)
    if (!n) return voiceFit(v, key)
    // While the old one is still here its replacement can be picked, but is never suggested (under 20 = no tag).
    return here.has(VOICE_SWITCH.find((x) => x.oldName === n)?.oldId) ? Math.min(voiceFit(v, key), 0) : voiceFit(v, key, n)
  }
  return list
    .map((v, i) => ({ v, i, fit: fitOf(v) }))
    .sort((a, b) => b.fit - a.fit || a.i - b.i)
    .map(({ v, fit }) => ({ ...v, fit }))
}

/** The voice to pick for a new channel in this group, or null. */
export function bestVoice(voices = [], key) {
  return rankVoices(voices, key)[0] || null
}

/** Voices that clearly fit (shown with a "Best for …" tag): the top few with a real match. */
export function bestForIds(voices = [], key, n = 3) {
  return rankVoices(voices, key).filter((v) => v.fit >= 20).slice(0, n).map((v) => v.id)
}

export const voiceSettingsFor = (key) => ({ ...voiceGroup(key).settings, use_speaker_boost: true })
export const captionLookFor = (key) => voiceGroup(key).captions
export const cameraMoveFor = (key) => voiceGroup(key).camera

// ElevenLabs' published labels for its standard voices; our voice list often arrives without them.
const STANDARD_GENDER = {
  female: ['Sarah', 'Laura', 'Alice', 'Matilda', 'Jessica', 'Lily', 'Bella', 'Aria', 'Charlotte', 'Rachel', 'Domi', 'Elli', 'Emily', 'Dorothy', 'Freya', 'Gigi', 'Grace', 'Mimi', 'Nicole', 'Serena', 'Glinda'],
  male: ['Roger', 'Charlie', 'George', 'Callum', 'Harry', 'Liam', 'Will', 'Eric', 'Chris', 'Brian', 'Daniel', 'Adam', 'Bill', 'Antoni', 'Arnold', 'Clyde', 'Dave', 'Drew', 'Ethan', 'Fin', 'James', 'Jeremy', 'Josh', 'Michael', 'Patrick', 'Paul', 'Sam', 'Thomas'],
  neutral: ['River'],
}
/** A voice's gender label: its own, or the published one for a standard voice; '' when unknown (a cloned voice, say). */
export function voiceGender(v) {
  const own = String(v?.gender || '').trim().toLowerCase()
  if (own) return own
  if (String(v?.category || '').toLowerCase() !== 'premade') return ''
  const name = String(v?.name || '').split(/[\s·-]/)[0]
  return Object.keys(STANDARD_GENDER).find((g) => STANDARD_GENDER[g].includes(name)) || ''
}

/**
 * A narrator, voice settings and caption look that belong to a visual style and win over the channel's genre.
 * 3D What-If (Zack D. Films-type Shorts): the user picked Warren (2 Dec 2026), read quicker and livelier than
 * the education default, with the Explainer captions.
 */
export const STYLE_KITS = {
  real_3d: { voiceId: '7QN34D2r3hCNwbOYIeK0', voiceName: 'Warren', settings: { stability: 0.35, similarity_boost: 0.75, style: 0.35, speed: 1.1 }, captions: 'explainer' },
}
export const styleKit = (styleId) => STYLE_KITS[styleId] || null
