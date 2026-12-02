/**
 * Shorts (15 to 90 seconds). Their first draft is usually written for a longer video, and cutting it down
 * loses the ending or stops mid-sentence. So the whole narration is rewritten to fit, as one short story.
 * Shared by server runs (lib/video-run.js) and videos made in the tab (dashboard); each passes its own
 * `rewrite(body)`, which calls /api/youtube/short (lib/short-agent.js) and resolves the new text (or ''). Railway's
 * section rewrite isn't used: it aims for the length of the text it is given, so it can't make a short draft longer.
 */
import { isShortLength } from './entitlements.js'
import { countSpokenWords, rebuildFullScript, scriptWordCount } from './faceless-length.js'

export { isShortLength }

/** How many words a Short may have: a little under its target, and almost none over. */
export function shortWordRange(targetWords, minRatio = 0.9) {
  const want = Math.max(1, Math.round(Number(targetWords) || 0))
  return { low: Math.ceil(want * minRatio), high: Math.max(want, Math.floor(want * 1.05)) }
}

const ABBREVIATION = /(?:^|\s)(?:Dr|Mr|Mrs|Ms|Prof|St|Jr|Sr|vs|No|Mt|Gen|Capt|Lt|[A-Z](?:\.[A-Z])*)\.$/

/** The sentences of a narration, with "Dr. Smith" and "U.S. troops" kept whole. */
export function splitSentences(text) {
  const parts = String(text || '').replace(/\s+/g, ' ').trim()
    .match(/.+?(?:[.!?…]+["”’')\]]*(?=\s|$)|[。！？]+["”’』」]*)|.+$/g) || []
  const out = []
  for (const raw of parts) {
    const part = raw.trim()
    if (!part) continue
    if (out.length && ABBREVIATION.test(out[out.length - 1])) out[out.length - 1] += ' ' + part
    else out.push(part)
  }
  return out
}

const joinSentences = (list) => list.reduce((all, s) => (!all ? s : all + (/[。！？]["”’』」]*$/.test(all) ? '' : ' ') + s), '')

/** Drop whole sentences until the text fits. The opening and the ending stay for as long as they can. */
export function dropMiddleSentences(text, most) {
  let list = splitSentences(text)
  const count = () => countSpokenWords(joinSentences(list))
  while (list.length > 2 && count() > most) {
    const over = count() - most
    const middle = list.map((s, i) => ({ i, n: countSpokenWords(s) })).slice(1, -1)
    // The smallest sentence that is enough on its own, else the longest one.
    const enough = middle.filter((x) => x.n >= over).sort((a, b) => a.n - b.n)
    const gone = enough[0] || middle.sort((a, b) => b.n - a.n)[0]
    list = list.filter((_, i) => i !== gone.i)
  }
  return joinSentences(list)
}

/** What the writer is asked for (lib/short-agent.js sends it). */
export function shortScriptPrompt({ topic, seconds, low, high, draft, previous = '' }) {
  const words = previous ? countSpokenWords(previous) : 0
  return [
    `Write the ENTIRE narration of a ${Math.round(seconds)} second vertical video, read out loud by one narrator. It is one complete short story, not part of a longer video.`,
    `Length: between ${low} and ${high} words. Count them before you answer. This matters most, because the video is exactly as long as the narration.`,
    '',
    'Topic: ' + topic,
    '',
    'Follow this shape, the one the biggest Shorts channels use:',
    '1. Hook: the first sentence, 12 words at most, drops the viewer straight into it. Put them in the situation ("If you swallow gum…", "If a bullet hit…") or say the most surprising true thing.',
    '2. Belief: one sentence on what most people think, or what you would expect to happen.',
    '3. Twist: the next sentence starts with "But" and shows what really happens.',
    seconds <= 30 ? '4. How: one or two facts that explain why. One idea only.' : '4. How: build on the twist with examples or steps that grow, each adding something new (a name, a number, a turn) and making the next one needed. Never pad or repeat.',
    '5. Payoff: the last sentence answers the hook. End there: no summary, no question, no call to follow or subscribe, and no teaser for another video.',
    'If the topic has no common belief to correct (a story or a list, say), skip the belief and use the "But" sentence for the turn in the story.',
    '6. If the topic promises a number of things, cover them all briefly if they fit. If not, cover fewer and never say how many.',
    '7. Sound like a person telling a friend: plain words, contractions and sentences of different lengths. Avoid "isn\'t just X, it\'s Y", "but here\'s the thing", "imagine", rhetorical questions, and rows of short, choppy sentences.',
    '8. Use the facts in the draft. If there is room for more, add only well-known facts you are sure of. Never invent names, numbers, quotes or studies. Keep myths and legends as they are told.',
    '9. Write in the same language as the draft.',
    '',
    'Draft to work from:',
    '"""',
    draft,
    '"""',
    ...(words ? ['', `Your last version was ${words} words, which is too ${words < low ? 'short' : 'long'}:`, '"""', previous, '"""', `Rewrite it to between ${low} and ${high} words.`] : []),
    '',
    'Return only the words to be spoken: no title, labels, quotation marks around it, markdown or notes.',
  ].join('\n')
}

/** Share sentences out between the parts, in order, so each can still be edited on its own. */
function intoParts(text, count) {
  const list = splitSentences(text)
  const n = Math.max(1, Math.min(count, list.length))
  const total = countSpokenWords(text)
  const parts = Array.from({ length: n }, () => [])
  let words = 0
  let at = 0
  list.forEach((s, i) => {
    const left = list.length - i
    // The next part starts once this one has its share, or when only enough sentences are left to fill the rest.
    if (parts[at].length && at < n - 1 && (words >= (total * (at + 1)) / n || left <= n - 1 - at)) at++
    parts[at].push(s)
    words += countSpokenWords(s)
  })
  return parts.map((p) => joinSentences(p))
}

/**
 * The script at the length of a Short. A draft that already fits is kept as it is; otherwise it is
 * rewritten (up to `tries` times) and the closest result used. It never ends mid-sentence, and throws only what
 * `stop` says must stop the run.
 */
export async function fitShortScript(script, { topic = '', seconds, targetWords, sections = 1, rewrite, minRatio = 0.9, tries = 3, stop } = {}) {
  if (!script || typeof script !== 'object') return script
  const draft = String((script.sections || []).map((s) => s?.text || '').filter(Boolean).join('\n\n') || script.full_script || '').trim()
  if (!draft) return script
  const { low, high } = shortWordRange(targetWords, minRatio)
  const off = (n) => (n < low ? low - n : n > high ? n - high : 0)
  if (!off(scriptWordCount(script))) return script
  let best = ''
  for (let k = 0; k < tries && typeof rewrite === 'function'; k++) {
    let next = ''
    try {
      next = String(await rewrite({ topic, seconds, words: targetWords, min_ratio: minRatio, draft, previous: best }) || '').trim()
    } catch (e) {
      if (stop?.(e)) throw e // the run stops here and carries on later
    }
    const n = countSpokenWords(next)
    // Far too short to be a story (an empty or cut-off answer) never replaces the draft.
    if (!next || n < low * 0.6) continue
    if (!best || off(n) < off(countSpokenWords(best))) best = next
    if (!off(countSpokenWords(best))) break
  }
  let text = best || draft
  if (countSpokenWords(text) > high) text = dropMiddleSentences(text, high)
  const names = ['Hook', 'Story', 'Payoff']
  const parts = intoParts(text, sections)
  return rebuildFullScript({
    ...script,
    sections: parts.map((t, i) => ({
      id: 's' + (i + 1),
      heading: parts.length === 1 ? 'Narration' : i === 0 ? names[0] : i === parts.length - 1 ? names[2] : names[1],
      text: t,
    })),
  })
}
