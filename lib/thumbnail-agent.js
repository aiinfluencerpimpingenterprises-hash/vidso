/**
 * Thumbnail director: decides what a thumbnail shows before anything is drawn.
 *
 * Built from vidIQ's 2026 study of 500 breakout thumbnails across 30 niches,
 * 1of10's outlier and face studies, Eden's 507K-video analysis, YouTube's
 * Test & Compare guidance and Google's Nano Banana Pro prompting tips:
 *  - one focal subject filling about a quarter to a third of the frame;
 *  - 0-4 words (under 25 characters) that add to the title, never repeat it;
 *  - readable at ~120px wide, high contrast, text opposite the subject,
 *    bottom-right corner clear for the duration stamp;
 *  - no collages, icon grids, charts or clutter (no lift, and the usual AI failure);
 *  - drawn in the channel's own art style so its thumbnails look like one series.
 * Looks that copy a kind of channel (lib/visual-styles.js `thumb`) use that channel kind's thumbnails instead,
 * and a 9:16 video gets a 9:16 cover.
 */
import { visualStyleById } from './visual-styles.js'
import { callLlm } from './claude.js'

/** A look's own thumbnail design, or null (exact style ids only, so a retired id never borrows one). */
export function styleThumb(look) {
  const s = look ? visualStyleById(look) : null
  return s && s.id === look && s.thumb ? s.thumb : null
}
const tallOf = (aspect) => String(aspect || '') === '9:16'

/** What top faceless channels in each kind of video put on the thumbnail. */
export const THUMB_RECIPES = {
  history: {
    name: 'History',
    subject: 'one painted historical figure (a ruler, soldier or ordinary person of the time) or one ruin, mid-action or in a charged moment',
    shot: 'figure on one third, side-lit, dark background, slight low angle',
    words: '0-3',
    palette: 'warm gold torchlight against deep blue dusk',
  },
  mystery: {
    name: 'Mystery',
    subject: 'one object or place that is wrong (an open door, a lone car, a photo, a silhouette in a window), never a gory image',
    shot: 'night scene with one coloured light source, the wrong detail lit',
    words: '1-3',
    palette: 'desaturated cold tones with exactly one red accent',
  },
  finance: {
    name: 'Money',
    subject: 'one huge number or one object that stands for the money (a gold bar, a stack of cash, a collapsing chart line drawn as one bold stroke, a burning banknote)',
    shot: 'the number or object takes about 40% of the frame, simple background',
    words: '1-3 (a number counts as a word)',
    palette: 'money green or alarm red against a deep teal or purple setting',
  },
  psychology: {
    name: 'Psychology',
    subject: 'one expressive character or one classical statue face showing the feeling the video is about',
    shot: 'tight crop on the face or upper body, text on the opposite side',
    words: '2-3',
    palette: 'muted background with one bright accent colour',
  },
  science: {
    name: 'Science and space',
    subject: 'one giant thing (a planet, star, creature or machine) with a tiny figure or object beside it for scale',
    shot: 'the giant thing fills more than half the frame, horizon low',
    words: '0-3',
    palette: 'saturated blue and purple with one orange light',
  },
  story: {
    name: 'Story',
    subject: 'one character at the moment of tension, the story readable at a glance',
    shot: 'medium close-up, the character on one third',
    words: '0-3',
    palette: 'mood-driven, high contrast',
  },
  kids: {
    name: 'Kids',
    subject: 'one or two bright, friendly characters doing the fun thing from the video',
    shot: 'centred, flat bright background',
    words: '0-2',
    palette: 'primary colours with white outlines',
  },
}

/**
 * Layouts that work without a creator's face (from vidIQ's thumbnail types and breakout study):
 * each video gets a few ideas in DIFFERENT layouts, so the options really differ.
 */
export const THUMB_FORMATS = {
  moment: { name: 'The moment', layout: 'one character caught at the most dramatic second of the story, mid-action, with a strong readable expression, in the real place it happens' },
  number: { name: 'Big number', layout: 'one huge number or amount as the headline, next to the one person or thing that number happened to' },
  question: { name: 'Burning question', layout: 'a dramatic wide scene of the place or event, with a short question or claim across the emptier part of it' },
  split: { name: 'Before and after', layout: 'the frame split down the middle into two contrasting halves (before and after, or one side against the other), the same subject on both sides, a clean hard divide' },
  object: { name: 'One object', layout: 'one object in extreme close-up doing something strange or impossible, a small figure or hand beside it for scale' },
  detail: { name: 'Circled detail', layout: 'a believable scene where one small strange detail is marked with a single hand-drawn red circle or arrow' },
}
export const formatById = (id) => THUMB_FORMATS[String(id || '').trim()] || null

/** Recipe key for a video: from its topic first (true crime, money…), then the channel kind. */
const TOPIC_RECIPES = [
  // Word starts, so "vanished", "murders" and "financial" match too.
  [/\b(murder|killer|crime|criminal|police|detective|heist|scam|fraud|cult|myster|unsolved|vanish|disappear|missing|haunt|creep|unexplain|curse|ghost|ufo)/i, 'mystery'],
  [/\b(money|financ|econom|stock|invest|bank|debt|inflation|rich|wealth|billion|million|crypto|market|compan|brand|ceo|startup|bankrupt|ftx|ponzi)/i, 'finance'],
  [/\b(space|planet|galax|universe|black hole|moon|mars|stars?\b|ocean|deep sea|volcan|physic|quantum|scien|creature|species|dinosaur|engineer|machine)/i, 'science'],
  [/\b(psycholog|brain|mind|habit|anxi|personalit|stoic|philosoph|lonel|narciss|confiden|emotion)/i, 'psychology'],
  [/\b(histor|ancient|rome|roman|egypt|mediev|empire|king|queen|pharaoh|viking|centur|war\b|battle|soldier|dynast)/i, 'history'],
]
const GROUP_RECIPE = { mystery: 'mystery', history: 'history', education: 'science', psychology: 'psychology', finance: 'finance', story: 'story', kids: 'kids' }

export function thumbRecipeKey({ topic = '', title = '', group = '' } = {}) {
  if (group === 'kids') return 'kids'
  const text = `${title} ${topic}`
  for (const [re, key] of TOPIC_RECIPES) if (re.test(text)) return key
  return GROUP_RECIPE[group] || 'story'
}

const STOP = new Set(['the', 'a', 'an', 'of', 'to', 'in', 'on', 'and', 'or', 'for', 'is', 'are', 'was', 'how', 'why', 'what', 'who', 'you', 'your', 'it', 'this', 'that', 'with', 'from', 'at', 'by', 'be', 'do', 'don\'t', 'not'])
const norm = (w) => String(w || '').toLowerCase().replace(/[^a-z0-9$%]/g, '')

/** Thumbnail words: at most 5 words / 30 characters, and never the title again. '' means no text. */
export function cleanThumbText(text, title = '', look = '') {
  const t0 = styleThumb(look)
  if (t0 && t0.words === 0) return ''
  // Some looks name the topic on the thumbnail (a science or war channel), so repeating the title is right there.
  if (t0?.title) title = ''
  let t = String(text || '').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim()
  if (!t || /^(none|no text|n\/a|-)$/i.test(t)) return ''
  const words = t.split(' ').slice(0, 5)
  t = words.join(' ')
  while (t.length > 30 && t.includes(' ')) t = t.split(' ').slice(0, -1).join(' ')
  if (t.length > 30) return ''
  // Repeating the title adds nothing: drop text that is all title words.
  const titleWords = new Set(String(title).split(/\s+/).map(norm).filter((w) => w && !STOP.has(w)))
  const own = t.split(' ').map(norm).filter((w) => w && !STOP.has(w))
  if (own.length && own.every((w) => titleWords.has(w))) return ''
  return t.toUpperCase()
}

/** The brief for the director model: `count` ideas, each in a different layout. */
export function thumbnailDirectorPrompt({ title = '', topic = '', hook = '', artStyle = '', recipeKey = 'story', avoid = '', note = '', count = 1, look = '', aspect = '16:9' } = {}) {
  const r = THUMB_RECIPES[recipeKey] || THUMB_RECIPES.story
  const t = styleThumb(look)
  const n = Math.max(1, Math.min(4, Number(count) || 1))
  const one = '{"format":"one of the layout ids","subject":"what is shown, concrete and visual, one sentence","emotion":"the one feeling","shot":"camera and lighting in a few words","side":"left or right (where the subject sits)","background":"the real place behind the subject and its light and colour, in a few words","text":"2 to 5 words, or empty","accent":"the one word of the text to colour, or empty","cue":"none, arrow or circle","cue_at":"exactly what the arrow or circle marks, or empty","palette":"2-3 named colours"}'
  return [
    `You art-direct YouTube thumbnails for a faceless channel. ${n > 1 ? `Design ${n} DIFFERENT thumbnails for one video, each in a different layout, so the creator has a real choice.` : 'Decide what ONE thumbnail shows.'}`,
    `Video title: "${String(title).slice(0, 140)}".`,
    topic && topic !== title ? `Topic: ${String(topic).slice(0, 300)}.` : '',
    hook ? `The video opens with: "${String(hook).slice(0, 300)}".` : '',
    artStyle ? `Every image on this channel is drawn in this art style: ${String(artStyle).slice(0, 200)}. The thumbnail uses it too.` : '',
    `Layouts to choose from: ${Object.entries(THUMB_FORMATS).map(([id, f]) => `${id} (${f.layout})`).join('; ')}.`,
    t?.photo ? 'This is a documentary made from real archival footage: the thumbnail is a real photograph of the event, so pick the most striking real moment, place, machine or person of the time, and favour the moment or one object layout; never a symbol, drawing or invented scene. Any words must be true facts of this story (a real year, place, name, number or time); never guess or invent a number.' : '',
    t ? `This channel's thumbnails follow the design that wins for its kind of channel: ${t.brief}. ${t.words === 0 ? 'They have no text: always return an empty text.' : `Text: ${t.words} words.`} Where this design differs from the rules below, follow this design.` : `What works for ${r.name} thumbnails: ${r.subject}; ${r.palette}.`,
    tallOf(aspect) ? 'This video is vertical (a Short): the thumbnail is a 9:16 cover, so stack the subject and any words from top to bottom.' : '',
    'Rules for every thumbnail:',
    '- One idea a stranger gets in under a second at phone size. One focal subject, big and cropped tight (a third to half of the frame). A split layout shows the same subject twice.',
    '- Show the specific story moment, not a symbol of the topic. If the story is about a person, show an anonymous character (no real likeness) at their most dramatic moment with a clear, genuine expression. If it is about a thing or place, show it in a dramatic state that raises a question.',
    '- A real setting behind the subject, with depth, light and colour: name the place, the light source and its colour. Never a plain black, plain dark or empty background. Bright subject against a darker, colourful background; favour orange, teal, yellow or purple contrasts.',
    '- Text is 2 to 5 short words that ADD to the title and never repeat its words: a number, a short claim, a question, or what someone said. It must make sense on its own to someone who has not read the title ("HE LOST IT ALL", "$2 BILLION GONE", "WHY DID NOBODY NOTICE?"), never a bare number or two unrelated words. About one thumbnail in four works best with no text.',
    '- At most one cue: an arrow or a circle that points at the detail that matters. Most thumbnails need none.',
    '- Never a generic symbol: no lone coins, Bitcoin logos, dollar signs, stock arrows, globes, lightbulbs, question marks as objects, brains with gears. Never collages, icon grids, infographics, charts with axes, emoji, logos, real celebrities or gore.',
    avoid ? `Make ${n > 1 ? 'them' : 'it'} clearly different from the last thumbnail, which showed: ${String(avoid).slice(0, 200)}.` : '',
    note ? `The creator asked for: ${String(note).slice(0, 300)}.` : '',
    n > 1
      ? `Return JSON only, no markdown: {"concepts":[${one}, ... ${n} in all, best first, each a different format]}`
      : `Return JSON only, no markdown: ${one}`,
  ].filter(Boolean).join('\n')
}

function cleanConcept(d) {
  if (!d || typeof d !== 'object') return null
  const s = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n)
  const subject = s(d.subject, 260)
  if (subject.length < 8) return null
  const cue = /arrow/i.test(d.cue) ? 'arrow' : /circle/i.test(d.cue) ? 'circle' : ''
  return {
    format: formatById(d.format) ? String(d.format).trim() : 'moment',
    subject,
    emotion: s(d.emotion, 60),
    shot: s(d.shot, 120),
    side: /left/i.test(d.side) ? 'left' : 'right',
    background: s(d.background, 160),
    text: s(d.text, 60),
    accent: s(d.accent, 20),
    cue,
    cueAt: cue ? s(d.cue_at || d.cueAt, 120) : '',
    palette: s(d.palette, 80),
  }
}

/** Every usable idea in the director's answer (one object, or {"concepts":[...]}), different formats first. */
export function parseDirectorConcepts(raw, max = 4) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return []
  let d
  try { d = JSON.parse(m[0]) } catch { return [] }
  const list = (Array.isArray(d?.concepts) ? d.concepts : [d]).map(cleanConcept).filter(Boolean)
  const seen = new Set()
  const fresh = list.filter((c) => (seen.has(c.format) ? false : (seen.add(c.format), true)))
  return [...fresh, ...list.filter((c) => !fresh.includes(c))].slice(0, max)
}

export function parseDirectorResponse(raw) {
  return parseDirectorConcepts(raw, 1)[0] || null
}

/** A concept without the director (model down): the recipe's subject for this title. */
export function fallbackConcept({ title = '', recipeKey = 'story' } = {}) {
  const r = THUMB_RECIPES[recipeKey] || THUMB_RECIPES.story
  return { format: 'moment', subject: `${r.subject}, for a video titled "${String(title).slice(0, 120)}"`, emotion: 'tension', shot: r.shot, side: 'right', background: 'the place the story happens, lit by one strong coloured light', text: '', accent: '', cue: '', palette: r.palette }
}

/** The image prompt, written as a shot brief: subject, setting, emotion, then the words. */
export function thumbnailImagePrompt({ concept, title = '', artStyle = '', hasRefs = false, look = '', aspect = '16:9' } = {}) {
  const c = concept || fallbackConcept({ title })
  const t = styleThumb(look)
  const tall = tallOf(aspect)
  const photo = !!t?.photo // a real-footage look: the thumbnail is a real (colourised) photograph, not a drawing
  const fromPhoto = photo && hasRefs
  const text = cleanThumbText(c.text, title, look)
  const other = c.side === 'left' ? 'right' : 'left'
  const f = formatById(c.format) || THUMB_FORMATS.moment
  const split = c.format === 'split'
  const accent = text && c.accent && text.includes(String(c.accent).toUpperCase()) ? String(c.accent).toUpperCase() : ''
  return [
    tall ? 'A 9:16 vertical YouTube Shorts cover, 1080x1920, designed to be clicked: one full-bleed image that fills the whole tall canvas edge to edge.' : 'A 16:9 YouTube thumbnail, 1920x1080, designed to be clicked: one full-bleed image that fills the whole canvas edge to edge.',
    t ? `Thumbnail design: ${t.brief}.` : '',
    hasRefs ? (photo
      ? 'The first attached image is a real archival photograph from the video and IS the thumbnail: keep its real moment, subject, people, place and composition, and only recrop it, restore it, sharpen it and colourise it (any other attached pictures are only for period details). Never replace it with a different, invented scene.'
      : 'Draw it in exactly the same art style, line work, colours and character design as the attached reference image(s); do not copy their layout.') : '',
    photo ? 'It must look like a genuine photograph taken at the time with a camera of that era: film-era colours like a colourised print or old colour film, visible film grain, slightly soft period lenses, natural available light, real imperfections. Never a modern digital photo, never glossy studio or rim lighting, never a film still, drawing, painting or 3D render.'
      : artStyle ? `Art style: ${String(artStyle).slice(0, 220)}.${t ? ' Draw the whole image in this art style, never as a photograph.' : ''}` : '',
    // A real photo given: the photo decides what is shown; the idea only steers the crop, colour and words.
    fromPhoto ? `The story is about: ${c.subject}. Show it only through what is really in the first photograph: keep its people, objects and moment, never swap them for this description.` : `Layout: ${f.layout}.`,
    fromPhoto ? '' : `Subject: ${c.subject}. Emotion: ${c.emotion || 'tension'}, shown clearly and honestly on the face and body, not a generic shocked face.`,
    fromPhoto ? 'Shot: recrop the photograph to 16:9 with its main subject big on one side, leaving a darker area for the words.'
      : split
      ? `Shot: ${c.shot || 'matching framing on both halves'}; each half shows its subject big and close.`
      : photo ? `Shot: ${c.shot || 'as a press photographer of the time would frame it'}; the subject sits on the ${c.side} side, big in the frame, in the natural light of the real place.`
      : `Shot: ${c.shot || 'close-up'}; the subject sits on the ${c.side} side, big and cropped tight, filling a third to half of the frame, sharp and brightly lit with a rim light that separates it from the background.`,
    t ? `Setting: ${t.bg || c.background || 'as the design says'}.` : `Setting: ${c.background || 'the place the story happens'}. A real place with depth, slightly out of focus behind the subject, darker than the subject but full of colour and light. Never a plain black, flat or empty background.`,
    photo
      ? `Colour: ${c.palette || 'natural, slightly warm colourised tones'}; natural and true to the period, never neon or oversaturated, with strong light-and-dark contrast and a soft dark vignette so it stands out in a feed of other thumbnails.`
      : `Colour: ${c.palette || 'orange against teal'}; saturated, with strong contrast between subject and background, so it stands out in a feed of other thumbnails.`,
    text
      ? (t?.lettering
        ? `Headline: the words '${text}' exactly once, spelled exactly, ${t.lettering}, very large and readable on a phone, never covering the subject's face. These words are the only lettering in the whole image: nothing written on signs, screens, papers, clothing or objects.`
        : `Headline: the words '${text}' exactly once, spelled exactly, in a heavy condensed bold sans-serif, on one or two lines, very large (each line about a fifth of the image height, readable on a phone), white with a thick black outline and a soft drop shadow${accent ? `, with the word '${accent}' in bright yellow` : ''}, ${tall ? 'in the top or bottom third' : split ? 'across the top' : `in the ${other} side`}, never covering the subject's face. These words are the only lettering in the whole image: nothing written on signs, screens, papers, clothing or objects.`)
      : 'No text at all: no letters, words, numbers, labels, engravings, signs or logos anywhere in the image, including on objects, screens and clothing.',
    c.cue === 'arrow' ? `One bold hand-drawn red arrow with a white edge points at ${c.cueAt || 'the detail that matters'}, and at nothing else. No other arrows.` : c.cue === 'circle' ? `One hand-drawn red circle is drawn around ${c.cueAt || 'the detail that matters'}, and around nothing else. No other marks.` : 'No arrows and no circles.',
    'Nothing important in the bottom-right corner or touching the edges; the artwork itself continues into the corners.',
    'No frame, no border, no panel outline, no boxes, no blank or white rectangles, no placeholders, no timestamps, no play buttons, no UI, no icons, no infographic, no charts, no collage, no grid, no emoji, no watermark, no real celebrities.',
  ].filter(Boolean).join(' ')
}

export const DIRECTOR_MODEL = 'anthropic/claude-sonnet-4.5'
export const DIRECTOR_FALLBACK_MODEL = 'google/gemini-2.5-flash-lite' // 2.5 Flash left fal (OpenRouter) in Dec 2026

/** Server side: one fal any-llm call with a fallback model. */
export async function runThumbnailDirector({ title, topic, hook, artStyle, recipeKey, avoid, note, count = 1, look = '', aspect = '16:9', falKey, model, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('Thumbnail director is not configured on this deployment.')
  if (!String(title || topic || '').trim()) throw new Error('A title is required.')
  const prompt = thumbnailDirectorPrompt({ title, topic, hook, artStyle, recipeKey, avoid, note, count, look, aspect })
  let lastError = null
  for (const m of [model || DIRECTOR_MODEL, DIRECTOR_FALLBACK_MODEL].filter((x, i, a) => a.indexOf(x) === i)) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm', {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: m, prompt }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.output) throw new Error(data?.detail?.[0]?.msg || data?.error || 'Thumbnail model returned nothing')
      const concepts = parseDirectorConcepts(data.output, Math.max(1, Math.min(4, Number(count) || 1))).map((c) => ({ ...c, text: cleanThumbText(c.text, title, look) }))
      if (concepts.length) return { concept: concepts[0], concepts, model: m }
      lastError = new Error('Thumbnail model returned no usable concept')
    } catch (e) {
      lastError = e
    }
  }
  throw lastError || new Error('Thumbnail director failed')
}

/** The brief for the vision judge: which candidate is the better, cleaner thumbnail. */
export function thumbnailJudgePrompt({ title = '', text = '', texts = null, count = 2 } = {}) {
  // Different ideas carry different words: say what each image should read.
  const each = Array.isArray(texts) && texts.length === count
    ? 'The only words that should appear: ' + texts.map((t, i) => `image ${i + 1}: ${String(t || '').trim() ? `'${String(t).slice(0, 40)}'` : 'no words at all'}`).join('; ') + '. These are different ideas for the same video, so judge each on its own.'
    : ''
  return [
    `You are judging ${count} candidate YouTube thumbnails (images 1 to ${count}, in order) for a video titled "${String(title).slice(0, 140)}".`,
    each || (text ? `The only words that should appear are: '${String(text).slice(0, 40)}'.` : 'There should be no words in the image.'),
    'Reject an image (score 0) if it has any of these: misspelled or garbled words, extra words or fake small lettering, a white or blank box, a frame or border, a timestamp or UI element, a collage or grid, a plain black or empty background, distorted faces or hands.',
    'Otherwise score 1-10 for: one clear idea that reads at phone size, emotion and a curiosity gap, strong colour contrast, a background with depth that does not compete with the subject, text easy to read and placed away from the subject.',
    'Return JSON only, no markdown: {"scores":[one score per image],"best":index starting at 1,"problem":"the main problem with the worst one, or empty"}',
  ].join('\n')
}

export function parseJudgeResponse(raw, count = 2) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return null
  let d
  try { d = JSON.parse(m[0]) } catch { return null }
  const scores = Array.isArray(d.scores) ? d.scores.slice(0, count).map((n) => Math.max(0, Math.min(10, Number(n) || 0))) : []
  let best = Number(d.best) - 1
  if (!(best >= 0 && best < count)) best = scores.length ? scores.indexOf(Math.max(...scores)) : 0
  if (scores.length === count && scores[best] < Math.max(...scores)) best = scores.indexOf(Math.max(...scores))
  return { best, scores, problem: String(d.problem || '').slice(0, 200) }
}

export const JUDGE_MODEL = 'anthropic/claude-sonnet-4.5'
export const JUDGE_FALLBACK_MODEL = 'google/gemini-2.5-flash-lite' // 2.5 Flash left fal (OpenRouter) in Dec 2026

/** Server side: one fal any-llm vision call that compares the candidates. */
export async function runThumbnailJudge({ images = [], title, text, texts, falKey, fetchImpl = fetch } = {}) {
  const urls = (Array.isArray(images) ? images : []).filter((u) => /^https?:/.test(String(u || ''))).slice(0, 4)
  if (!falKey) throw new Error('Thumbnail judge is not configured on this deployment.')
  if (urls.length < 2) return { best: 0, scores: [], problem: '' }
  const prompt = thumbnailJudgePrompt({ title, text, texts: Array.isArray(texts) ? texts.slice(0, urls.length) : null, count: urls.length })
  let lastError = null
  for (const m of [JUDGE_MODEL, JUDGE_FALLBACK_MODEL]) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm/vision', {
        method: 'POST',
        headers: { Authorization: 'Key ' + falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: m, prompt, image_urls: urls }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.output) throw new Error(data?.detail?.[0]?.msg || data?.error || 'Judge returned nothing')
      const out = parseJudgeResponse(data.output, urls.length)
      if (out) return { ...out, model: m }
      lastError = new Error('Judge returned no usable answer')
    } catch (e) {
      lastError = e
    }
  }
  throw lastError || new Error('Thumbnail judge failed')
}
