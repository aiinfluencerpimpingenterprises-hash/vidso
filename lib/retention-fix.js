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

const countWords = (t) => String(t || '').split(/\s+/).filter(Boolean).length

/**
 * @returns {Promise<{ script, before, after, fixed }>} the improved script (a copy), scores before and
 * after, and how many parts were rewritten. Never throws: on any failure the part keeps its text.
 */
export async function improveScriptRetention(script, { rewrite, onStatus, goal = 85, rounds = 2, maxParts = 3 } = {}) {
  let s = { ...script, sections: (script?.sections || []).map((x) => ({ ...x })) }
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
    for (const [i, notes] of targets) {
      const sec = s.sections[i]
      const have = Math.max(20, countWords(sec.text))
      let next = ''
      try { next = String(await rewrite(sec, notes.join(' '), have) || '').trim() } catch (_) { next = '' }
      const n = countWords(next)
      // Keep the rewrite only if it is about the same length (a rewrite must not shrink or pad the video).
      if (next && n >= have * 0.7 && n <= have * 1.4) {
        s.sections[i] = { ...sec, text: next }
        changed = true
        fixed++
      }
    }
    if (!changed) break
    s.full_script = s.sections.map((x) => x.text).join('\n\n')
    const now = checkRetention({ title: s.title, sections: s.sections })
    // A round that made things worse is undone.
    if (now.score < last.score) { s = before; break }
    last = now
  }
  return { script: s, before: first.score, after: last.score, fixed }
}
