/**
 * Retention pass on a written script, before any narration is recorded: run the retention check,
 * rewrite the parts it flags (with the fix it suggests), and check again, up to two rounds or until
 * the score reaches the goal. Fixing the script here is cheap; a weak spot found after the video is
 * made costs a new narration and render.
 *
 * Shared by the in-tab pipeline (dashboard) and server runs (lib/video-run.js); each passes its own
 * `rewrite(section, note, targetWords)` that calls the Script agent and resolves the new text (or '').
 */
import { checkRetention } from './retention-check.js'
import { countSpokenWords as countWords, maxScriptWords, scriptWordCount } from './faceless-length.js'


/**
 * @returns {Promise<{ script, before, after, fixed }>} the improved script (a copy), scores before and
 * after, and how many parts were rewritten. Never throws: on any failure the part keeps its text.
 */
export async function improveScriptRetention(script, { rewrite, onStatus, goal = 85, rounds = 2, maxParts = 3, targetWords = 0 } = {}) {
  let s = { ...script, sections: (script?.sections || []).map((x) => ({ ...x })) }
  const most = maxScriptWords({ sections: s.sections }, targetWords)
  const first = checkRetention({ title: s.title, sections: s.sections })
  let last = first
  let fixed = 0
  if (typeof rewrite !== 'function' || !s.sections.length) return { script: s, before: first.score, after: first.score, fixed }
  for (let round = 0; round < rounds; round++) {
    // Robotic writing is always fixed: a strong hook can't make up for how the whole script sounds.
    if (last.score >= goal && !last.checks.some((c) => c.id === 'spoken' && c.status === 'fix')) break
    // The checks that point at one part and say how to fix it; several notes for one part go together.
    const byPart = new Map()
    for (const c of last.checks) {
      if (c.status === 'good' || !c.note || !(c.part >= 0) || !s.sections[c.part]) continue
      for (const p of c.parts?.length ? c.parts : [c.part]) if (s.sections[p]) byPart.set(p, [...(byPart.get(p) || []), c.note])
    }
    const targets = [...byPart.entries()].slice(0, maxParts)
    if (!targets.length) break
    try { onStatus?.(`Retention check ${last.score}/100: fixing ${targets.length} weak spot${targets.length === 1 ? '' : 's'} in the script`) } catch (_) {}
    const before = { ...s, sections: s.sections.map((x) => ({ ...x })) }
    let changed = false
    const fixedBefore = fixed
    for (const [i, notes] of targets) {
      const sec = s.sections[i]
      const have = Math.max(20, countWords(sec.text))
      // Rewrites tend to come back longer, so say how much room there is. One that is still too long
      // gets one more try; then this part keeps its words, so the video stays the length that was picked.
      const room = most - (scriptWordCount({ sections: s.sections }) - countWords(sec.text))
      const limit = Math.floor(Math.min(room, have * 1.15))
      const ask = async (text, note) => {
        try { return String(await rewrite({ ...sec, text }, `${note} Use at most ${limit} words.`, Math.min(have, limit)) || '').trim() } catch (_) { return '' }
      }
      let next = await ask(sec.text, notes.join(' '))
      if (next && countWords(next) > limit) next = await ask(next, 'Shorten this part without losing what happens or chopping it into short lines.')
      const n = countWords(next)
      if (next && n >= have * 0.7 && n <= limit) {
        s.sections[i] = { ...sec, text: next }
        changed = true
        fixed++
      }
    }
    if (!changed) break
    s.full_script = s.sections.map((x) => x.text).join('\n\n')
    const now = checkRetention({ title: s.title, sections: s.sections })
    // A round that made things worse is undone.
    if (now.score < last.score) { s = before; fixed = fixedBefore; break }
    last = now
  }
  return { script: s, before: first.score, after: last.score, fixed }
}
