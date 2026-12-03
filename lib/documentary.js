/**
 * Documentary videos (the user's call, 3 Dec 2026): real footage instead of drawn scenes, like the documentary
 * channels, but checked so a shot never shows something unrelated to what is being said.
 *
 * For each 5-second shot:
 *   1. Claude writes what to search for: an archive phrase (old or official footage) and a stock phrase.
 *   2. NASA, Wikimedia Commons (public domain / CC0) and Pexels are searched (lib/archive-search.js).
 *   3. A vision model looks at the candidates and picks the one that shows what the narration says, or none.
 *   4. A shot with nothing fitting gets an AI picture drawn as a documentary photograph (normal picture price).
 * Footage costs nothing; the checks are ours to pay. Server side, except the pure helpers.
 */
import { callLlm } from './claude.js'
import { commonsInline, isCommonsFile, reachable, searchFootage, withVideoFile } from './archive-search.js'
import { secondsFromDurationId } from './entitlements.js'
import { FOOTAGE_DRAWN_SHARE, footageMaxDrawn } from './visual-styles.js'

export const DOCUMENTARY_STYLE = 'doc_footage'
/** A documentary cuts every 5 seconds or so: footage holds attention for less time than a drawn scene. */
export const DOC_SCENE_SECONDS = 5
/** Shots planned and checked per call, so one call stays inside a server step. */
export const DOC_BATCH = 6
/** At most one shot in three is drawn by AI (lib/visual-styles.js): what the price quote counts, and capDrawn enforces. */
export const DOC_PICTURE_SHARE = FOOTAGE_DRAWN_SHARE
export const maxDrawn = footageMaxDrawn

const PLAN_MODELS = ['anthropic/claude-sonnet-4.5', 'anthropic/claude-haiku-5.5']
// Gemini 2.5 Flash left fal in Dec 2026; Flash Lite still works.
const PICK_MODELS = ['anthropic/claude-haiku-5.5', 'google/gemini-2.5-flash-lite']
const MAX_CANDIDATES = 8

export const isDocumentary = (style) => String(style || '') === DOCUMENTARY_STYLE

/**
 * A documentary comes in two shapes (the user's call, 3 Dec 2026): widescreen long-form of 3 minutes or more, or a
 * vertical Short of 90 seconds at most. The shape decides the length: a Short length on a wide video becomes
 * 3 minutes, a long length on a vertical one becomes 60 seconds, and any other shape is widescreen. (Picking a
 * length moves the shape first, through aspectForLength, so the length someone picks is kept.)
 */
export const DOC_SHORTEST = 'long_180'
export const DOC_SHORT_DEFAULT = 'shorts_60'
export const DOC_SHORT_LONGEST = 90
export function documentaryFormat({ style, aspect, durationId } = {}) {
  if (!isDocumentary(style)) return { aspect, durationId }
  const seconds = secondsFromDurationId(durationId) || 0
  if (aspect === '9:16') return { aspect, durationId: seconds > 0 && seconds <= DOC_SHORT_LONGEST ? durationId : DOC_SHORT_DEFAULT }
  return { aspect: '16:9', durationId: seconds > DOC_SHORT_LONGEST ? durationId : DOC_SHORTEST }
}

export function footagePlanPrompt({ shots = [], topic = '' } = {}) {
  return [
    `You are the researcher for a documentary about: ${String(topic || '').slice(0, 300) || 'the topic in the narration'}.`,
    'For each shot below, decide what footage would show exactly what the narration says during it, and write search phrases.',
    'Return only JSON: {"subject":"...","shots":[{"i":0,"archive":"...","stock":"...","picture":"...","map":null}]}',
    '- "subject": 2 to 5 words naming the documentary\'s main subject the way an archive would file it (e.g. "HMHS Britannic", "Apollo 11", "Great Depression"), used when a shot\'s own search finds nothing.',
    '- "archive": 2 to 5 words to search NASA and Wikimedia Commons for real historical or official photos and film (people, events, places, objects by their real names, with a year if it helps). "" when the shot is general and stock video fits better.',
    '- "stock": 2 to 4 plain words for modern stock video that fits the mood or action (e.g. "ocean waves storm", "old map close up"). Never a person\'s name.',
    '- "picture": 20 to 40 words describing one documentary photograph to draw if no footage fits: who or what, where, when, from what camera angle. No text, signs or captions in it.',
    'Every shot needs all three fields. Keep the subject of the documentary in every phrase, so "the ship sank" searches for the ship by name.',
    '- "map": only for a shot whose narration is about where something is or a journey across places (a route, a migration, a border, a front line, a voyage). Then {"what": "15 to 35 words: the region shown and the route or area marked", "labels": ["2 to 5 real place names to print on the map"]}. Otherwise null. At most one shot in six is a map.',
    '',
    'Shots:',
    ...shots.map((s) => `${s.i}: ${String(s.text || '').replace(/\s+/g, ' ').trim().slice(0, 400)}`),
  ].join('\n')
}

export function parseFootagePlan(raw, wanted) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return {}
  let data
  try { data = JSON.parse(m[0]) } catch (_) { return {} }
  const out = {}
  const words = (s, n) => String(s || '').replace(/["\n]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, n).join(' ')
  for (const s of Array.isArray(data?.shots) ? data.shots : []) {
    const i = Number(s?.i)
    if (!Number.isInteger(i) || !wanted.has(i)) continue
    const what = String(s?.map?.what || '').replace(/\s+/g, ' ').trim().slice(0, 300)
    const labels = (Array.isArray(s?.map?.labels) ? s.map.labels : []).map((x) => String(x || '').replace(/[^\p{L}\p{N} .,'-]/gu, '').trim().slice(0, 40)).filter(Boolean).slice(0, 5)
    out[i] = { archive: words(s.archive, 6), stock: words(s.stock, 5), picture: String(s.picture || '').replace(/\s+/g, ' ').trim().slice(0, 400), ...(what ? { map: { what, labels } } : {}) }
  }
  return out
}

/** The documentary's main subject from the planner's reply, for a broader search ('' when it gave none). */
export function planSubject(raw) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return ''
  try { return String(JSON.parse(m[0])?.subject || '').replace(/["\n]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ') } catch (_) { return '' }
}

/**
 * A drawn map for a shot about places or a journey. Maps are the one picture with words in them: only the place
 * names the planner listed, so nothing else is made up.
 */
export function mapImagePrompt({ what = '', labels = [], aspect = '16:9' } = {}) {
  const names = (Array.isArray(labels) ? labels : []).filter(Boolean)
  return [
    'A documentary map, like the maps in a history documentary: an aged paper relief map with muted earth colours, soft shaded terrain, clear coastlines, rivers and borders, seen from straight above.',
    `It shows: ${String(what || '').trim().replace(/([^.!?])$/, '$1.')}`,
    'Any route is a bold dark red line with an arrow; any area is softly shaded.',
    names.length ? `The only words on the map are these place names, each spelled exactly, small and clear in a classic serif: ${names.map((n) => `"${n}"`).join(', ')}.` : 'No words or labels on the map.',
    'No title, legend, compass card, scale bar, logos or watermarks.',
    `The map fills the entire image edge to edge. ${aspect === '9:16' ? 'Vertical 9:16' : 'Wide 16:9'} composition.`,
  ].join(' ')
}

/** Where a map shot's description is kept on a scene: "map: …" with its labels after a bar. */
export const mapSceneText = (map) => (map?.what ? `${map.what} | ${(map.labels || []).join(', ')}` : '')
export function mapFromSceneText(text) {
  const [what, labels = ''] = String(text || '').split(' | ')
  return { what: what.trim(), labels: labels.split(',').map((x) => x.trim()).filter(Boolean) }
}

/** A candidate as it is kept on a scene, for swapping in later (no API key is ever in it). */
export function altOf(c) {
  // A Commons picture is copied into our storage only when it is used, so it is kept as a file to open.
  const commons = c.source === 'commons'
  return {
    source: c.source,
    kind: c.kind === 'video' ? 'clip' : 'photo',
    url: commons ? '' : c.url || '',
    files: commons ? c.url || '' : c.files || '',
    thumb: c.thumb || '',
    title: String(c.title || '').slice(0, 120),
    credit: c.credit || '',
    start: Number(c.start) || 0,
    seconds: Number(c.duration) || 0,
    ...(c.fit ? { fit: true } : {}),
  }
}
export const MAX_ALTS = 5

/**
 * The vision pick for one shot. `loose` is the second try, when nothing shows exactly what is said: real footage of
 * the same subject or era, or timeless stock that fits the mood, beats a drawn picture.
 */
export function pickPrompt({ text = '', topic = '', candidates = [], aspect = '16:9', loose = false } = {}) {
  return [
    `These ${candidates.length} pictures are candidates for one shot of a documentary${topic ? ` about ${String(topic).slice(0, 200)}` : ''}.`,
    `The narration during the shot: "${String(text || '').replace(/\s+/g, ' ').trim().slice(0, 400)}"`,
    ...(loose ? [
      'None may show exactly what is said. Pick one that still belongs in this documentary at this moment: the same ship, person, place, event or era seen at another time, or a scene that fits the mood.',
      'Modern stock footage is fine only when nothing in it shows the wrong era: sea, sky, weather, landscapes, water, smoke, fire, or close-ups of hands, paper or objects. Modern people, clothes, cars, buildings or ships are wrong.',
      'Reject pictures with large text, watermarks, logos, screenshots, diagrams, charts, maps with labels or collages, and anything about a different subject.',
    ] : [
      'Pick the one that clearly shows what the narration is about (the right person, event, place, object or era), and would look good full screen in a documentary.',
      'Reject pictures with large text, watermarks, logos, screenshots, diagrams, charts, maps with labels, collages, or anything from the wrong era or place. A picture that is merely pretty but unrelated is wrong.',
    ]),
    'When a video fits as well as a photo, pick the video: moving footage holds attention.',
    ...(aspect === '9:16' ? ['The video is a vertical Short: only the middle third of a wide picture is seen, so prefer one whose subject is in the centre.'] : []),
    'Candidates, in the same order as the pictures:',
    ...candidates.map((c, n) => `${n + 1}. ${c.kind === 'video' ? 'video' : 'photo'} from ${c.source}${c.title ? ': ' + c.title : ''}${c.date ? ' (' + c.date + ')' : ''}`),
    'Return only JSON: {"pick": number of the best one, or 0 if none fits, "also": [numbers of the other pictures that also clearly belong in this documentary: its subject, era and place, with no text, watermark or modern things in them]}',
  ].join('\n')
}

/** The other candidates the picker said belong in the documentary (1-based), for borrowing when a shot has none. */
export function parseAlso(raw, count) {
  const m = String(raw || '').match(/\{[\s\S]*\}/)
  if (!m) return []
  try {
    const list = JSON.parse(m[0])?.also
    return Array.isArray(list) ? [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= count))] : []
  } catch (_) {
    return []
  }
}

export function parsePick(raw, count) {
  const m = String(raw || '').match(/\{[\s\S]*?\}/)
  if (!m) return 0
  try {
    const n = Number(JSON.parse(m[0])?.pick)
    return Number.isInteger(n) && n >= 1 && n <= count ? n : 0
  } catch (_) {
    return 0
  }
}

/**
 * Which candidates are worth showing the vision model: long enough to cover the shot, not already used in this
 * video, not a tall film in a wide video, and a mix of sources (archive first: it is what makes it a documentary).
 */
export function shortlist(candidates = [], { seconds = DOC_SCENE_SECONDS, used = [], aspect = '16:9' } = {}) {
  const taken = new Set(used)
  const tall = aspect === '9:16'
  const ok = candidates.filter((c) => {
    if (!c?.thumb || [c.url, c.thumb, c.files].some((k) => k && taken.has(k))) return false
    if (c.kind === 'video' && c.duration && c.duration < seconds) return false
    // Below 360p, film looks blurry in a 1080p video.
    if (c.kind === 'video' && c.height && c.height < 360) return false
    // A tall film in a wide video would be a thin strip. A wide one in a vertical Short is cropped to its middle,
    // as archive film nearly always is wide; the picker is told to prefer a centred subject.
    if (!tall && c.kind === 'video' && c.width && c.height && c.width < c.height * 0.9) return false
    return true
  })
  // Taken in turns from each source (archives before stock), so one source with many loose matches can't crowd out
  // the others, and the same picture under the same title is shown once.
  const order = ['dvids', 'archive.org', 'nasa', 'openverse', 'commons', 'pexels', 'pixabay']
  const titles = new Set()
  const bySource = new Map()
  for (const c of ok) {
    const t = String(c.title || '').toLowerCase().replace(/\s*\(at \d+s\)$/, '')
    if (c.kind === 'photo' && t && titles.has(t)) continue
    titles.add(t)
    if (!bySource.has(c.source)) bySource.set(c.source, [])
    bySource.get(c.source).push(c)
  }
  const queues = [...bySource.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)).map((k) => bySource.get(k))
  const out = []
  while (out.length < MAX_CANDIDATES && queues.some((q) => q.length)) for (const q of queues) if (q.length && out.length < MAX_CANDIDATES) out.push(q.shift())
  return out
}

async function ask(models, body, fetchImpl, vision = false) {
  for (const model of models) {
    try {
      const res = await callLlm(fetchImpl, 'https://fal.run/fal-ai/any-llm' + (vision ? '/vision' : ''), {
        method: 'POST',
        headers: { Authorization: 'Key ' + body.falKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt: body.prompt, ...(vision ? { image_urls: body.images } : {}) }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.output) return data.output
    } catch (_) {}
  }
  return ''
}

/**
 * Find footage for a batch of shots ({ i, text, seconds }). `pexels(query)` returns Railway's stock clips.
 * `used` lists links already in the video, so nothing repeats. Returns one entry per shot:
 * { i, kind: 'clip' | 'photo' | '', url, credit, seconds (a clip's length, 0 if unknown), picture }: an empty kind
 * means draw `picture` instead.
 */
export async function runDocumentaryFind({ shots = [], topic = '', aspect = '16:9', used = [], falKey, pexels, mirror, fetchImpl = fetch } = {}) {
  if (!falKey) throw new Error('Documentaries are not configured on this deployment.')
  const list = (Array.isArray(shots) ? shots : []).slice(0, DOC_BATCH).map((s, k) => ({
    i: Number.isInteger(s?.i) ? s.i : k,
    text: String(s?.text || '').slice(0, 600),
    seconds: Number(s?.seconds) || DOC_SCENE_SECONDS,
  }))
  if (!list.length) return []
  const raw = await ask(PLAN_MODELS, { falKey, prompt: footagePlanPrompt({ shots: list, topic }) }, fetchImpl)
  const plan = parseFootagePlan(raw, new Set(list.map((s) => s.i)))
  const subject = planSubject(raw) || String(topic || '').split(/\s+/).slice(0, 5).join(' ')
  const taken = new Set(used)
  const isTaken = (c) => [c.url, c.thumb, c.files].some((k) => k && taken.has(k))
  // The picker also names the other candidates that belong in this documentary: only those may be borrowed later.
  const pick = async (s, options, loose = false) => {
    // Commons pictures are sent inline (the models can't fetch Wikimedia); one that can't be read is left out.
    for (const c of options) if (c.source === 'commons' && !c.inline) c.inline = await commonsInline(c.thumb || c.url, fetchImpl)
    for (let k = options.length - 1; k >= 0; k--) if (options[k].source === 'commons' && !options[k].inline) options.splice(k, 1)
    if (!options.length) return 0
    const raw = await ask(PICK_MODELS, { falKey, prompt: pickPrompt({ text: s.text, topic, candidates: options, aspect, loose }), images: options.map((c) => c.inline || c.thumb) }, fetchImpl, true)
    for (const k of parseAlso(raw, options.length)) options[k - 1].fit = true
    const n = parsePick(raw, options.length)
    if (n) options[n - 1].fit = true
    return n
  }
  // The documentary's main subject, searched once a batch for shots whose own search found nothing that fits.
  let subjectFinds = null
  const bySubject = () => (subjectFinds ||= subject ? searchFootage({ archive: subject, pexels, fetchImpl }).catch(() => []) : Promise.resolve([]))
  // The file a pick really uses: a Commons picture is copied into our storage first (fal can't fetch Wikimedia).
  const open = async (c) => {
    const f = await withVideoFile(c, fetchImpl)
    if (f?.source !== 'commons') return f
    const url = mirror ? await mirror(f.url).catch(() => '') : ''
    return url ? { ...f, url, key: f.url } : null
  }
  // Every shot is searched and checked at the same time (one after another took about 14 seconds a shot).
  let maps = 0
  const tried = await Promise.all(list.map(async (s) => {
    const p = plan[s.i] || { archive: '', stock: '', picture: '' }
    // A map shot is drawn, not searched (at most one in a batch).
    if (p.map && maps++ < 1) return { s, p, options: [], n: 0, map: p.map }
    if (p.map) delete p.map
    try {
      let options = shortlist(await searchFootage({ archive: p.archive, stock: p.stock, pexels, fetchImpl }), { seconds: s.seconds, used: [...taken], aspect })
      let n = options.length ? await pick(s, options) : 0
      // Real footage of the same subject or era, or timeless stock, before anything is drawn: a looser look at the
      // same finds, then at what the documentary's main subject finds.
      let loose = false
      if (!n && options.length) { n = await pick(s, options, true); loose = !!n }
      if (!n) {
        const seen = new Set(options.map((c) => c.thumb))
        const more = shortlist((await bySubject()).filter((c) => !seen.has(c.thumb)), { seconds: s.seconds, used: [...taken], aspect })
        const k = more.length ? await pick(s, more, true) : 0
        if (k) { options = [...more, ...options]; n = k; loose = true }
      }
      return { s, p, options, n, loose }
    } catch (_) {
      return { s, p, options: [], n: 0 }
    }
  }))
  const out = []
  // Then in order, so two shots never use the same clip: a shot whose pick was just used asks again without it.
  for (const { s, p, options, n, map, loose } of tried) {
    const picture = p.picture || s.text
    if (map) { out.push({ i: s.i, kind: '', url: '', credit: '', map: true, picture: mapSceneText(map), alts: [] }); continue }
    let found = null
    let choice = null
    try {
      choice = n ? options[n - 1] : null
      if (choice && isTaken(choice)) {
        const rest = options.filter((c) => !isTaken(c))
        const again = rest.length ? await pick(s, rest, loose) : 0
        choice = again ? rest[again - 1] : null
      }
      if (choice) found = await open(choice)
      // Only a file that really downloads is used; otherwise the next best is asked for, once.
      if (choice && !(found?.url && await reachable(found.url, fetchImpl))) {
        const broken = choice
        const rest = options.filter((c) => c !== broken && !isTaken(c))
        const again = rest.length ? await pick(s, rest, loose) : 0
        choice = again ? rest[again - 1] : null
        found = choice ? await open(choice) : null
        if (found?.url && !(await reachable(found.url, fetchImpl))) { found = null; choice = null }
        options.splice(options.indexOf(broken), 1)
      }
    } catch (_) {}
    if (found?.url) {
      // `key` names it for later batches (a NASA video's file link is only known once it is picked).
      const key = found.files || found.thumb
      for (const k of [found.url, found.thumb, found.files, key]) if (k) taken.add(k)
    }
    if (found?.url) {
      out.push({ i: s.i, kind: found.kind === 'video' ? 'clip' : 'photo', url: found.url, key: found.files || found.thumb, thumb: found.thumb || '', title: String(choice?.title || found.title || '').slice(0, 120), start: Number(found.start) || 0, credit: found.credit || '', seconds: Number(found.duration) || 0, picture, options })
    } else {
      out.push({ i: s.i, kind: '', url: '', credit: '', picture, options })
    }
  }
  // The other good finds stay with each shot, so it can be swapped later in the editor, for free. Worked out once
  // every shot has picked, so none of them is already in the video.
  // Finds the picker said belong in the documentary come first: they are the ones capDrawn may borrow.
  return out.map(({ options = [], ...r }) => (r.map ? r : { ...r, alts: options.filter((c) => !isTaken(c)).sort((a, b) => !!b.fit - !!a.fit).slice(0, MAX_ALTS).map(altOf) }))
}

/**
 * The most shots a documentary may draw: a third of its shots, counted from the length that was picked as well as
 * the shots it really has, so a narration that runs a little long can't push it past its quote.
 */
export function drawCap(shots, pickedSeconds = 0) {
  const planned = Number(pickedSeconds) > 0 ? maxDrawn(Math.round(Number(pickedSeconds) / DOC_SCENE_SECONDS)) : Infinity
  return Math.min(maxDrawn(shots), planned)
}

/**
 * Keeps a documentary to its quote. At most `cap` shots without footage are drawn: maps first, then spread evenly
 * through the video. Every other shot without footage borrows real footage instead: a kept find of the nearest
 * shot that the picker said belongs in the documentary and isn't in the video yet, or else a real picture already
 * in it from at least three shots away, each shown twice at most (photos before clips). A shot with nothing to
 * borrow is left empty and shows a neighbour's picture; it is never drawn over the cap.
 *
 * `shots`: [{ i, url (its footage, '' when none), kind, thumb, key, credit, start, seconds, map, alts }].
 * Returns { borrow: { [i]: footage like a find }, skip: [i, …] }.
 */
export function capDrawn(shots = [], cap = maxDrawn(shots.length)) {
  const list = [...shots].sort((a, b) => a.i - b.i)
  const need = list.filter((s) => !s.url)
  const out = { borrow: {}, skip: [] }
  const limit = Math.max(0, Math.floor(Number(cap) || 0))
  if (need.length <= limit) return out
  const drawn = new Set(need.filter((s) => s.map).slice(0, limit).map((s) => s.i))
  const rest = need.filter((s) => !drawn.has(s.i))
  const room = limit - drawn.size
  for (let k = 0; k < room; k++) drawn.add(rest[Math.floor(((k + 0.5) * rest.length) / room)].i)
  const pos = new Map(list.map((s, k) => [s.i, k]))
  // The same picture is often uploaded twice under other links: one with the same title counts as used too.
  const titleOf = (x) => String(x?.title || '').toLowerCase().replace(/\s*\(at \d+s\)$/, '').replace(/[^a-z0-9]+/g, ' ').trim()
  const used = new Set(list.flatMap((s) => [s.url, s.thumb, s.key, titleOf(s) && 'title:' + titleOf(s)]).filter(Boolean))
  const isUsed = (a) => [a.url, a.thumb, a.files, titleOf(a) && 'title:' + titleOf(a)].some((k) => k && used.has(k))
  // Only finds the picker said belong in this documentary: the rest of a search can be anything.
  // A Commons find has no usable link until it is copied: it is borrowed as `open`, for the caller to copy first.
  const pool = list.flatMap((s) => (Array.isArray(s.alts) ? s.alts : []).filter((a) => a?.fit && (a.url || (a.source === 'commons' && a.files))).map((a) => ({ a, at: pos.get(s.i) })))
  const repeats = new Map()
  for (const s of rest) {
    if (drawn.has(s.i)) continue
    const at = pos.get(s.i)
    const near = pool.filter(({ a }) => !isUsed(a)).sort((x, y) => Math.abs(x.at - at) - Math.abs(y.at - at))[0]
    if (near) {
      const a = near.a
      for (const k of [a.url, a.thumb, a.files, titleOf(a) && 'title:' + titleOf(a)]) if (k) used.add(k)
      out.borrow[s.i] = { kind: a.kind === 'clip' ? 'clip' : 'photo', url: a.url || '', thumb: a.thumb || '', key: a.files || a.thumb || '', title: a.title || '', credit: a.credit || 'Footage', start: Number(a.start) || 0, seconds: Number(a.seconds) || 0, ...(a.url ? {} : { open: a }) }
      continue
    }
    // A real picture is shown at most twice, three shots or more apart: more than that looks like a loop.
    const again = list
      .filter((x) => x.url && Math.abs(pos.get(x.i) - at) >= 3 && !repeats.get(x.i))
      .sort((x, y) => (x.kind === 'clip') - (y.kind === 'clip') || (repeats.get(x.i) || 0) - (repeats.get(y.i) || 0) || Math.abs(pos.get(x.i) - at) - Math.abs(pos.get(y.i) - at))[0]
    if (again) {
      repeats.set(again.i, (repeats.get(again.i) || 0) + 1)
      out.borrow[s.i] = { kind: again.kind === 'clip' ? 'clip' : 'photo', url: again.url, thumb: again.thumb || '', key: again.key || '', credit: again.credit || 'Footage', start: Number(again.start) || 0, seconds: Number(again.seconds) || 0, repeat: true }
      continue
    }
    out.skip.push(s.i)
  }
  return out
}

/**
 * Get a kept candidate's file when it is swapped in (a NASA video or DVIDS asset is only opened then).
 * Only those kinds of link are accepted (and a Commons file only through Railway's copy), so this can't be used
 * to fetch anything else.
 */
export async function resolveAlt(alt, { fetchImpl = fetch, env, mirror } = {}) {
  const c = alt && typeof alt === 'object' ? alt : {}
  const files = String(c.files || '')
  // A Commons picture: copied into our storage (Railway), as fal can't fetch Wikimedia.
  if (c.source === 'commons' && c.kind !== 'clip') return isCommonsFile(files) && mirror ? (await mirror(files).catch(() => '')) || '' : ''
  const nasa = c.source === 'nasa' && /^https:\/\/images-assets\.nasa\.gov\/video\/[^?#]+\/collection\.json$/.test(files)
  const dvids = c.source === 'dvids' && /^dvids:(video|image):\d{1,12}$/.test(files)
  if (!nasa && !dvids) return ''
  const out = await withVideoFile({ source: c.source, kind: c.kind === 'clip' ? 'video' : 'photo', url: '', files }, fetchImpl, env)
  return out?.url || ''
}

// Credit names as people know them (Openverse gives its own source ids).
const CREDIT_NAMES = { flickr: 'Flickr', rawpixel: 'rawpixel', clevelandmuseum: 'Cleveland Museum of Art', 'archive.org': 'Internet Archive', nasa: 'NASA', dvids: 'DVIDS', pexels: 'Pexels', pixabay: 'Pixabay' }
export function creditName(credit) {
  const raw = String(credit || '').split(' / ')[0].trim()
  const key = raw.toLowerCase()
  if (CREDIT_NAMES[key]) return CREDIT_NAMES[key]
  if (/^smithsonian/.test(key)) return 'Smithsonian'
  return raw ? raw.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()) : ''
}

/**
 * The sources line for a documentary's YouTube description: who the footage came from, most-used first, and the
 * notices some of them ask for. '' when nothing real was used.
 */
export function footageCredits(scenes = []) {
  const count = new Map()
  for (const sc of Array.isArray(scenes) ? scenes : []) {
    const name = creditName(sc?.credit)
    if (name && name !== 'Footage') count.set(name, (count.get(name) || 0) + 1)
  }
  if (!count.size) return ''
  const names = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n)
  const stock = names.filter((n) => n === 'Pexels' || n === 'Pixabay')
  const archive = names.filter((n) => !stock.includes(n))
  const lines = []
  if (archive.length) lines.push('Archive footage and photos (public domain): ' + archive.join(', ') + '.')
  if (stock.length) lines.push('Stock footage: ' + stock.join(', ') + '.')
  if (names.includes('DVIDS')) lines.push('The appearance of U.S. Department of Defense visual information does not imply or constitute DoD endorsement.')
  if (names.includes('NASA')) lines.push('NASA material is used under NASA\'s media guidelines; no endorsement is implied.')
  return 'Sources:\n' + lines.join('\n')
}

/** Which of these links don't download any more (at most 400 checked, 8 at a time). */
export async function brokenLinks(urls = [], fetchImpl = fetch) {
  const list = [...new Set((Array.isArray(urls) ? urls : []).map(String).filter((u) => /^https:\/\//.test(u)))].slice(0, 400)
  const bad = []
  for (let k = 0; k < list.length; k += 8) {
    const part = list.slice(k, k + 8)
    const ok = await Promise.all(part.map((u) => reachable(u, fetchImpl)))
    part.forEach((u, n) => { if (!ok[n]) bad.push(u) })
  }
  return bad
}

/**
 * Before joining: footage shots whose file no longer downloads get their next kept find that does (`ok(url)`),
 * else lose their footage and borrow a nearby picture. Changes `scenes` in place; returns how many were fixed.
 * `resolve(alt)` opens a kept NASA video or DVIDS asset. Used by the server video and the in-tab one.
 */
export async function repairFootage(scenes = [], bad = [], { ok, resolve, fill } = {}) {
  const broken = new Set(bad)
  let fixed = 0
  for (const sc of scenes) {
    const u = sc.clip || sc.image
    if (!sc.credit || !u || !broken.has(u)) continue
    fixed++
    let done = false
    for (const alt of Array.isArray(sc.alts) ? [...sc.alts] : []) {
      const url = alt.url || (resolve ? await resolve(alt).catch(() => '') : '')
      if (!url || broken.has(url) || (ok && !(await ok(url).catch(() => false)))) continue
      applyAlt(sc, alt, url)
      sc.alts = sc.alts.filter((x) => x !== alt)
      done = true
      break
    }
    if (!done) {
      sc.clip = ''
      sc.image = ''
      for (const k of ['credit', 'thumb', 'clipStart', 'clipSeconds']) delete sc[k]
    }
  }
  if (fixed && fill) {
    const stills = scenes.filter((sc) => !sc.clip)
    const g = fill(stills.map((sc) => sc.image))
    stills.forEach((sc, k) => { if (g.filled.has(k)) sc.image = g.images[k] })
  }
  return fixed
}

/** Put a kept find on a shot (swapping in the editor, or replacing a broken file). */
export function applyAlt(sc, alt, url) {
  if (alt.kind === 'clip') {
    sc.clip = url
    sc.clipSeconds = Number(alt.seconds) || (sc.end - sc.start)
    if (alt.start) sc.clipStart = Number(alt.start); else delete sc.clipStart
    sc.image = ''
  } else {
    sc.image = url
    sc.clip = ''
    delete sc.clipStart
    delete sc.clipSeconds
  }
  sc.thumb = alt.thumb || ''
  sc.credit = alt.credit || 'Footage'
  delete sc.map
  sc.motion = ''
}
