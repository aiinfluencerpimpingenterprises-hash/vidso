/**
 * What makes a script sound read out by a machine, however good the voice is: most lines are
 * short, so the narrator starts and stops at the same beat, and the writing explains what things
 * mean ("It shows…", "It's not X, it's Y") instead of telling what happens.
 *
 * `list` is the script's sentences: [{ text, words, part }].
 */
const SHORT = 8
const START = String.raw`(?:^|[,;:]\s+(?:and |but )?)`
/** Essay lines: the narrator explains the story instead of telling it. */
const ESSAY = new RegExp(START + String.raw`(?:it|this|that)(?:['’]s| is| was)? (?:really |all |also )?(?:about(?! (?:an? |half |\d|midnight|noon|dawn|dusk|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|a hundred|the (?:size|same|length|height|time|age|weight)))|shows?|explains?|illustrates?|reveals?|represents?|reminds? us|a reminder|a testament|proves? that|tells us)\b`, 'i')
/** "It isn't X, it's Y" and "They weren't just X, they were Y", in one sentence. */
const FLIP = /\b(?:(?:is|was|are|were)(?:n['’]t| not)|(?:it|that)['’]s not)\b[^.!?]{2,60}[,;—-]\s*(?:it|they|this|that|he|she)(?:['’](?:s|re)| is| was| are| were)\b/i

export function narrationTells(list = []) {
  const all = (Array.isArray(list) ? list : []).filter((s) => s?.words > 0)
  const none = { status: 'good', detail: 'It flows like someone telling a story.', part: 0, parts: [], note: '', shortShare: 0, stock: 0 }
  if (all.length < 6) return none
  const isShort = (s) => s.words <= SHORT
  const isStock = (s) => ESSAY.test(s.text) || FLIP.test(s.text)
  const short = all.filter(isShort).length
  const stock = all.filter(isStock)
  const shortShare = short / all.length
  // Judged per sentence, so a long script isn't marked down for a couple of these.
  const stockShare = stock.length / all.length
  const choppy = shortShare > 0.38 ? 2 : shortShare > 0.28 ? 1 : 0
  const essay = stock.length >= 3 && stockShare > 0.08 ? 2 : stock.length >= 2 && stockShare > 0.05 ? 1 : 0
  const worst = Math.max(choppy, essay)
  if (!worst) return { ...none, shortShare, stock: stock.length }

  // The part with the most of it, so the rewrite goes where it helps.
  const count = {}
  for (const s of all) count[s.part] = (count[s.part] || 0) + (choppy && isShort(s) ? 1 : 0) + (essay && isStock(s) ? 2 : 0)
  const ranked = Object.entries(count).filter((x) => x[1] >= 2).sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0])).map((x) => Number(x[0]))
  const parts = ranked.length ? ranked : [all[0].part]
  const why = []
  if (choppy) why.push(`${Math.round(shortShare * 100)}% of the lines are ${SHORT} words or fewer, so the narrator keeps stopping`)
  if (essay) why.push(`${stock.length} lines explain the story instead of telling it ("${stock[0].text.slice(0, 60).replace(/\s+\S*$/, '')}…")`)
  const detail = why.join('; ')
  return {
    status: worst === 2 ? 'fix' : 'ok',
    detail: detail[0].toUpperCase() + detail.slice(1) + '.',
    part: parts[0],
    parts,
    note: 'Make it sound told, not read out: join choppy lines into flowing 12-24 word sentences, and swap lines explaining the meaning ("It shows", "It is about") for what happens. Same facts and length.',
    shortShare,
    stock: stock.length,
  }
}
