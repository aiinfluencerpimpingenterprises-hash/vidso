/**
 * Stock footage matching, done in the app on top of the clips the media job returns.
 * The job matches clips to the video's topic (a handful of search phrases, cycled), so the same clip
 * shows up twice and a line about 1956 gets modern footage. Here every shot gets its own search phrase
 * (written from the words spoken during it) and a clip no other shot is using.
 *
 * Pure helpers (tested in tests/stock-match.test.mjs); the dashboard does the searching.
 */

/** The narration spoken during each shot. Falls back to an even split of the script when there are no word timings. */
export function shotTexts(timeline = [], words = [], fullScript = '') {
  const timed = (Array.isArray(words) ? words : []).filter((w) => Number.isFinite(Number(w?.start)) && String(w?.word || w?.text || '').trim())
  if (timed.length) {
    return timeline.map((s) => timed.filter((w) => Number(w.start) < Number(s.end) && Number(w.end ?? w.start) > Number(s.start)).map((w) => String(w.word || w.text).trim()).join(' '))
  }
  const all = String(fullScript || '').split(/\s+/).filter(Boolean)
  const total = Number(timeline[timeline.length - 1]?.end) || 0
  if (!all.length || !total) return timeline.map(() => '')
  return timeline.map((s) => all.slice(Math.floor((s.start / total) * all.length), Math.max(Math.floor((s.start / total) * all.length) + 1, Math.floor((s.end / total) * all.length))).join(' '))
}

const clean = (p) => String(p || '').toLowerCase().replace(/[^a-z0-9' -]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ')

/**
 * One search phrase per shot, with at most `maxSearches` different phrases (stock libraries limit how
 * often they can be searched): once the limit is reached, a shot reuses the phrase of the shot before it.
 * A shot with no phrase keeps the one the media job used.
 */
export function shotPhrases(timeline = [], phrases = {}, maxSearches = 40) {
  const seen = new Set()
  let last = ''
  return timeline.map((s, i) => {
    let p = clean(phrases[i]) || clean(s.query)
    if (!seen.has(p) && seen.size >= maxSearches) p = last || p
    if (p) { seen.add(p); last = p }
    return p
  })
}

const idOf = (c) => String(c?.id || c?.url || '')
const fits = (c, aspect) => {
  const w = Number(c?.width), h = Number(c?.height)
  if (!w || !h) return true
  return aspect === '9:16' ? h >= w : w >= h
}

/**
 * Give every shot a clip nobody else is using. `found` maps a phrase to its search results.
 * Order of preference: an unused, right-shaped result for the shot's own phrase; then an unused one for
 * any phrase; then the shot's original clip. Returns the new timeline with how many were replaced and
 * how many repeats are left.
 */
export function assignClips(timeline = [], phrases = [], found = {}, aspect = '16:9') {
  const used = new Set()
  let replaced = 0
  const everything = Object.values(found).flat()
  const out = timeline.map((s, i) => {
    const pick = (list) => (list || []).find((c) => c?.url && fits(c, aspect) && !used.has(idOf(c)))
    const own = pick(found[phrases[i]])
    const c = own || (used.has(idOf(s)) ? pick(everything) : null)
    if (!c) { used.add(idOf(s)); return s }
    used.add(idOf(c))
    replaced++
    return { ...s, id: c.id || s.id, url: c.url, preview: c.preview || null, query: own ? phrases[i] : (c.query || phrases[i] || s.query), width: c.width, height: c.height, duration: c.duration || 0,
      photographer: c.photographer || null, pexels_url: c.pexels_url || null, source: c.source || s.source || 'stock', clip_start: c.clip_start || 0 }
  })
  const ids = out.map(idOf)
  return { timeline: out, replaced, repeats: ids.length - new Set(ids).size }
}
