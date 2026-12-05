/**
 * Server-side video runs: the Agents pipeline as a step-by-step state machine,
 * so a video keeps being made after the tab is closed.
 *
 * A run is a plain JSON record. `advanceRun(run, io)` does one bounded piece of
 * work (each well under a serverless time limit), moves `run.stage` on, and
 * records what the team did in `run.log` / `run.crew`. The caller saves the
 * record and schedules the next step. All network goes through `io.call`, so
 * the engine is testable without a server.
 *
 * Stages: script → expand → hook → title → media → scenes_plan (or film_plan → film_refs) → scenes_draw
 *         → scenes_animate → compose → render → save → done  (or 'error')
 */

import {
  capScriptToTarget,
  maxScriptWords,
  facelessMediaPayloadExtras,
  facelessScriptPayload,
  mergeMediaJobs,
  mergeNewSections,
  needsMoreSections,
  packScriptRequest,
  padListSections,
  rebuildFullScript,
  scriptTimeoutMs,
  scriptWordCount,
  sectionNeedsExpand,
  splitScriptForMedia,
  stitchSectionText,
  trimSpokenText,
  wordsPerSection,
  countSpokenWords,
  dropRepeatedHook,
  cleanPace,
  isMateriallyShort,
} from './faceless-length.js'
import { measuredPace } from './voice-pace.js'
import { TTS_CHUNK_CHARS, voiceoverPlaylist } from './faceless-media-fallback.js'
import { recoverScriptData, parseScriptResponse } from './json-repair.js'
import { hookRewriteInstruction, openingOf, scoreHook } from './viral-playbook.js'
import { fillSceneGaps, longStills, planScenes, sceneImagePrompt, sceneMotionPrompt, usesFootage, visualStyleById } from './visual-styles.js'
import { DOC_BATCH, capDrawn, documentaryFormat, drawCap, footageCredits, mapFromSceneText, mapImagePrompt, repairFootage } from './documentary.js'
import { estimateWordsFromText } from './faceless-media-fallback.js'
import { videoModelById, SCENE_ANIMATION_MODEL } from './fal-video.js'
import { sceneImageModelFor } from './fal-image.js'
import { bibleItems, cutShots, cutsToPlan, filmClipSeconds, filmPictureRequest, filmScenes, sceneShot, shotMotionPrompt, usesFilm } from './film.js'
import { estimateVideoCredits } from './studio-credits.js'
import { planJoin, stepJoin, timelineFromJoin } from './scene-join.js'
import { improveScriptRetention } from './retention-fix.js'
import { fitShortScript, isShortLength } from './short-script.js'
import { angleBrief } from './channel-kit.js'
import { MAX_VIDEO_SECONDS, clampDurationId, secondsFromDurationId } from './entitlements.js'
import { THUMB_MODEL, thumbnailRequest } from './run-extras.js'

export const RUN_STAGES = ['script', 'expand', 'hook', 'title', 'retention', 'media', 'film_plan', 'film_refs', 'scenes_plan', 'footage', 'scenes_draw', 'scenes_animate', 'compose', 'render', 'save', 'thumb', 'done']
const AGENT_OF = { script: 'script', expand: 'script', hook: 'script', title: 'title', retention: 'script', media: 'voice', film_plan: 'agent', film_refs: 'agent', scenes_plan: 'agent', footage: 'agent', scenes_draw: 'agent', scenes_animate: 'agent', compose: 'agent', render: 'editor', save: 'editor', thumb: 'editor' }
const MAX_EXPAND_PASSES = 8
const IMAGE_BATCH = 8 // fal image jobs in flight at once
const VIDEO_BATCH = 6 // fal video jobs being made at once
const CLIPS_IN_FLIGHT = 24 // with the ones being upscaled (about 2 minutes each; fal runs 20 at once as fast as one)
const IMAGE_TIMEOUT_MS = 4 * 60 * 1000
const FILM_IMAGE_TIMEOUT_MS = 9 * 60 * 1000 // a film shot is checked too, and may be drawn again (lib/shot-check.js)
const COMPOSE_TIMEOUT_MS = 30 * 60 * 1000 // a 10 minute Animated video is about 300 small jobs
// A stage that runs past this fails the run with a message instead of staying "running" forever.
// Narration is recorded in parts one after another, so its deadline is per part (see stageDeadline).
export const STAGE_DEADLINES_MS = { media: 45 * 60 * 1000, compose: COMPOSE_TIMEOUT_MS, render: 60 * 60 * 1000 }
/**
 * A narration part whose step and progress haven't changed for this long has stalled: Railway waits on ElevenLabs
 * with no time limit of its own, so a request that never answers sat at "Generating voiceover…" (Dec 2026).
 */
export const NARRATION_STALL_MS = 8 * 60 * 1000
export const NARRATION_STALLED = 'The narration hasn\'t moved for 8 minutes: the voice service didn\'t answer. Press Try again to record it again.'
const STAGE_TIMEOUT_TEXT = {
  media: 'Recording the narration took too long. Try again.',
  compose: 'Joining the scenes took too long. Try again.',
  render: 'Rendering the video took too long. Try again.',
}
const STATUS_GIVE_UP_MS = 30 * 60 * 1000 // a clip fal never finishes
const BUSY_PAUSE_MS = 5000
const MAX_BUSY_ROUNDS = 200 // about ten minutes of a server too busy to start scenes; after that it counts as failing
const RETRY_STATUS = new Set([502, 503, 504])

/** The host stopped this chain of steps: always passed up to advanceRun, which pauses the run. */
const hostStopped = (e) => Number(e?.status) === 508
/** A dropped connection, a timeout or a busy server: says nothing about the job it was asked about. */
export function temporaryError(e) {
  if (e?.cancelled) return false
  const status = Number(e?.status) || 0
  return !status || status === 408 || status === 429 || (status >= 500 && status !== 501 && status !== 508)
}
/** Refused before anything was charged or started, so asking again is safe. */
const busyBeforeStart = (e) => Number(e?.status) === 503 || Number(e?.status) === 429
/** A status check that waits out a bad moment: null means "ask again". The stage's deadline limits it. */
async function checkJob(io, path) {
  try { return await io.call('upstream', 'GET', path) } catch (e) {
    if (!temporaryError(e)) throw e
    await io.sleep(BUSY_PAUSE_MS)
    return null
  }
}

const MAX_LOOP_BREAKS = 25
const RETRIES = 2

/** A dropped connection or a busy gateway, worth one more try. Our own timeout is not. */
function retryable(err, method, opts) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return false
  // A POST that failed after it was sent (dropped reply, 502 from a proxy) may already have started
  // paid work: repeating it would charge twice. Only status checks and calls marked idempotent repeat.
  if (method !== 'GET' && !opts?.idempotent) return false
  const status = Number(err?.status) || 0
  if (!status) return true
  return RETRY_STATUS.has(status)
}

/** io with every call retried twice (1s, then 2s) on network errors and 502/503/504. */
export function withRetry(io) {
  return {
    ...io,
    async call(base, method, path, body, opts) {
      for (let attempt = 0; ; attempt++) {
        try {
          return await io.call(base, method, path, body, opts)
        } catch (e) {
          if (attempt >= RETRIES || !retryable(e, String(method || 'GET').toUpperCase(), opts)) throw e
          await io.sleep(1000 * 2 ** attempt)
        }
      }
    },
  }
}

/** A new run record from the settings the Agents chat sends. */
export function newRun({ id, owner, settings = {}, now = Date.now() } = {}) {
  const given = settings || {}
  // A documentary is widescreen and 3 minutes or more, or a vertical Short of 90 seconds at most (lib/documentary.js).
  const doc = documentaryFormat({ style: given.visual?.style, aspect: given.aspect, durationId: given.durationId })
  const s = doc.durationId === given.durationId ? { ...given, aspect: doc.aspect ?? given.aspect } : { ...given, aspect: doc.aspect, durationId: doc.durationId, durationSeconds: secondsFromDurationId(doc.durationId) }
  return {
    id: String(id || ''),
    owner: String(owner || ''),
    created: now,
    updated: now,
    stage: s.script?.text ? 'title' : 'script',
    status: 'running', // running | done | error | cancelled
    error: '',
    steps: 0,
    settings: {
      topic: String(s.topic || '').trim().slice(0, 500),
      channel: String(s.channel || ''),
      durationId: clampDurationId(String(s.durationId || 'long_600')),
      durationSeconds: Math.min(MAX_VIDEO_SECONDS, Number(s.durationSeconds) || 600),
      aspect: s.aspect === '9:16' ? '9:16' : '16:9',
      angle: String(s.angle || 'auto'),
      voiceId: String(s.voiceId || ''),
      // This narrator's learned pace (words a minute), so the script is sized to come out at the picked length.
      wpm: cleanPace(s.wpm),
      voiceSettings: s.voiceSettings && typeof s.voiceSettings === 'object' ? s.voiceSettings : {},
      visual: {
        style: String(s.visual?.style || ''),
        mode: String(s.visual?.mode || 'cheapest'),
        pace: String(s.visual?.pace || 'normal'),
        characterUrl: String(s.visual?.characterUrl || ''),
        characterDesc: String(s.visual?.characterDesc || ''),
        look: s.visual?.look?.note ? { note: String(s.visual.look.note).slice(0, 420) } : null,
      },
      caption: s.caption && typeof s.caption === 'object' ? s.caption : null,
      captions: s.captions !== false, // the Captions tool in the + menu
      captionUpper: !!s.captionUpper, // caption looks shown in capitals
      music: s.music && s.music.url ? { url: String(s.music.url), volume: Number(s.music.volume ?? 0.25) } : null,
      // Pauses for the creator to check (the MCP connector): 'script' before narration, 'scenes' before drawing.
      review: Array.isArray(s.review) ? s.review.filter((x) => x === 'script' || x === 'scenes') : [],
    },
    // Own script (skips writing): the Agents "paste my script" flow sends it ready-made.
    script: s.script?.text ? s.script.built || null : null,
    payload: null,
    expandPasses: 0,
    hookScore: null,
    media: null,
    mediaChunks: null,
    mediaIdx: 0,
    mediaJobs: [],
    mediaJobId: '',
    scenes: null,
    videoModel: '',
    timeline: null,
    renderJobId: '',
    renderProgress: 0,
    videoUrl: '',
    crew: {},
    log: [],
    startedAt: now,
    finishedAt: 0,
  }
}

function say(run, agent, state, text, now = Date.now()) {
  run.crew[agent] = { state, text: String(text || '').slice(0, 200) }
  const last = run.log[run.log.length - 1]
  if (last && last.agent === agent && last.text === text) return
  run.log.push({ at: now, agent, state, text: String(text || '').slice(0, 200) })
  if (run.log.length > 80) run.log = run.log.slice(-80)
}

function fail(run, agent, message) {
  run.status = 'error'
  run.stage = 'error'
  run.error = String(message || 'Something went wrong').slice(0, 300)
  say(run, agent, 'stuck', run.error)
}

function scriptText(script) {
  return String(script?.full_script || (script?.sections || []).map((x) => x.text).join('\n\n'))
}

function unwrapScript(raw) {
  const recovered = recoverScriptData(raw, raw && raw.raw)
  if (recovered) return recovered
  if (raw && raw.script && typeof raw.script === 'object') return raw.script
  return raw
}

async function requestScript(run, io, extra) {
  const st = run.settings
  const body = { ...run.payload, ...packScriptRequest({ topic: st.topic, brief: run.payload.brief, extra }) }
  let raw
  try {
    raw = await io.call('gate', 'POST', '/api/faceless/script', body, { timeoutMs: Math.min(scriptTimeoutMs(st.durationSeconds), 240000) })
  } catch (e) {
    raw = recoverScriptData(e.body || e.data, e.raw)
    if (!raw) throw e
  }
  let data = unwrapScript(raw)
  if (!data || typeof data !== 'object' || (!Array.isArray(data.sections) && !String(data.full_script || '').trim())) {
    data = parseScriptResponse(typeof raw === 'string' ? raw : JSON.stringify(raw || {}))
  }
  if (!data) throw new Error('The script came back empty. Try again.')
  data.voice_id = st.voiceId
  data.voice_settings = st.voiceSettings?.voice_settings || st.voiceSettings
  data.duration_id = st.durationId
  data.duration_seconds = st.durationSeconds
  data.topic = st.topic
  data.aspect = st.aspect
  return data
}

async function rewriteSection(io, body) {
  // Through the gate: section rewrites are paid LLM work and need an active plan.
  const out = await io.call('gate', 'POST', '/api/faceless/script/section', body, { timeoutMs: 90000 })
  if (!out) return ''
  if (typeof out === 'string') return out
  const recovered = recoverScriptData(out, out.raw)
  if (recovered?.sections?.length) {
    const best = recovered.sections.reduce((a, b) => (countSpokenWords(b?.text) > countSpokenWords(a?.text) ? b : a))
    if (best?.text) return String(best.text)
  }
  return String(out.text || out.section?.text || out.rewritten || out.content || '')
}

async function pool(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const worker = async () => { while (next < items.length) { const k = next++; out[k] = await fn(items[k], k) } }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  return out
}

function videoDurationFor(model, seconds) {
  const list = Array.isArray(model?.durations) && model.durations.length ? model.durations : [5]
  return list.reduce((best, d) => (Math.abs(d - seconds) < Math.abs(best - seconds) ? d : best), list[0])
}

/** How many words this run's script is meant to have. */
const scriptTarget = (run) => run.payload?.final_target_words || run.payload?.target_words || 0

/**
 * Draw every item that has no picture yet, in batches, until done (true) or this step's time is up (false).
 * `url` names where an item keeps its picture; `request` is what to send for it. After three tries, or out of
 * credits, an item is left without one.
 */
async function drawPictures(run, io, items, { request, url, timeoutMs, note }) {
  const budget = io.now() + (io.budgetMs || 200000)
  const left = () => items.filter((s) => !s[url] && s.tries < 3)
  while (io.now() < budget && left().length) {
    let sent = 0
    const pending = left()
    const inFlight = pending.filter((s) => s.job)
    for (const sc of pending.filter((s) => !s.job).slice(0, Math.max(0, IMAGE_BATCH - inFlight.length))) {
      try {
        const start = await io.call('self', 'POST', '/api/generate/image', request(sc), { timeoutMs: 30000 })
        if (start?.urls?.[0]) sc[url] = start.urls[0]
        else if (start?.statusUrl) sc.job = { statusUrl: start.statusUrl, responseUrl: start.responseUrl, handle: start.handle || '', at: io.now() }
        else sc.tries++
        sent++
      } catch (e) {
        if (hostStopped(e)) throw e
        if (busyBeforeStart(e) && (run.busyRounds = (run.busyRounds || 0) + 1) < MAX_BUSY_ROUNDS) break // the next round asks again
        if (e?.status === 402) {
          // Out of credits: keep what was drawn and collect what is being drawn. Only a video with no
          // pictures at all stops.
          run.drawStopped = e.message || 'You ran out of credits.'
          items.forEach((s) => { if (!s[url] && !s.job) s.tries = 3 })
          break
        }
        sc.tries++
      }
    }
    if (sent) await io.checkpoint?.()
    for (const sc of items.filter((s) => s.job && !s[url])) {
      try {
        const st = await io.call('self', 'POST', '/api/generate/image-status', sc.job, { timeoutMs: 28000 })
        if (st?.done && st.urls?.[0]) { sc[url] = st.urls[0]; sc.job = null }
        else if (io.now() - sc.job.at > timeoutMs) { sc.job = null; sc.tries = run.drawStopped ? 3 : sc.tries + 1 }
      } catch (e) {
        if (hostStopped(e)) throw e
        // 422: fal says it failed (its cost went back). Anything else is a bad moment: the job is still running.
        if (e?.status === 422 || io.now() - sc.job.at > STATUS_GIVE_UP_MS) { sc.job = null; sc.tries = run.drawStopped ? 3 : sc.tries + 1 }
      }
    }
    say(run, 'agent', 'working', note(items.filter((s) => s[url]).length))
    if (left().length) await io.sleep(2500)
  }
  return !left().length
}

// ── stages ──────────────────────────────────────────────────────────────────
const STAGES = {
  async script(run, io) {
    const st = run.settings
    if (!st.topic) return fail(run, 'script', 'Give the agents a topic.')
    say(run, 'script', 'working', 'Writing the script')
    run.payload = facelessScriptPayload({ topic: st.topic, aspect: st.aspect, durationId: st.durationId, durationSeconds: st.durationSeconds, wpm: st.wpm })
    const note = angleBrief(st.angle)
    if (note) run.payload.brief = [run.payload.brief, note].filter(Boolean).join(' ')
    run.script = await requestScript(run, io)
    const target = run.payload.final_target_words || run.payload.target_words
    const short = scriptWordCount(run.script) < target * 0.95
    // A Short is fitted to its length in the next step, whatever its draft came back as.
    run.stage = isShortLength(st.durationSeconds) || short || needsMoreSections(run.script, run.payload.target_sections) ? 'expand' : 'hook'
    // A first draft can come back too long. One that still needs parts is trimmed once they are added.
    if (run.stage === 'hook') run.script = capScriptToTarget(run.script, target)
    say(run, 'script', 'working', `${scriptWordCount(run.script).toLocaleString('en-US')} words so far`)
  },

  /** One expansion pass per step: fill missing sections first, then lengthen the thin ones. */
  async expand(run, io) {
    const target = run.payload.final_target_words || run.payload.target_words
    const want = run.payload.target_sections || 1
    let data = run.script
    run.expandPasses++
    if (isShortLength(run.settings.durationSeconds)) {
      say(run, 'script', 'working', `Fitting the script into ${run.settings.durationSeconds} seconds`)
      run.script = await fitShortScript(data, {
        topic: run.settings.topic,
        seconds: run.settings.durationSeconds,
        targetWords: target,
        sections: want,
        // After a narration that came out short, the same script must not pass again.
        minRatio: run.relengthen ? 0.97 : 0.9,
        rewrite: async (body) => (await io.call('self', 'POST', '/api/youtube/short', body, { timeoutMs: 70000 }))?.text,
        stop: hostStopped,
      })
      run.stage = run.relengthen ? 'media' : 'hook'
      run.relengthen = false
      return
    }
    if (needsMoreSections(data, want)) {
      const have = (data.sections || []).length
      const batch = Math.min(4, want - have)
      say(run, 'script', 'working', `Writing parts ${have + 1}–${have + batch} of ${want}`)
      const covered = (data.sections || []).map((s) => String(s?.heading || '').trim()).filter(Boolean).join('; ')
      const extra = (covered ? 'Existing headings: ' + covered + '. ' : '') + `Return valid JSON with exactly ${batch} NEW sections for items ${have + 1} through ${have + batch} of ${want} in "${run.settings.topic}". Do not repeat existing headings. Max 70 words each. Valid JSON only.`
      try {
        const chunk = await requestScript(run, io, extra)
        const added = mergeNewSections(data.sections || [], chunk.sections || [], batch)
        data.sections = (data.sections || []).concat(added)
        if (!added.length) data.sections = padListSections(data.sections, want)
      } catch (e) {
        if (hostStopped(e)) throw e
        data.sections = padListSections(data.sections || [], want)
      }
      data = rebuildFullScript(data)
    } else {
      const per = wordsPerSection(target, Math.max((data.sections || []).length, want))
      const rows = (data.sections || []).map((sec, index) => ({ sec, index })).filter((r) => sectionNeedsExpand(r.sec.text, per, 0.9)).slice(0, 4)
      say(run, 'script', 'working', `${scriptWordCount(data).toLocaleString('en-US')} words, lengthening toward ${target.toLocaleString('en-US')}`)
      await pool(rows, 2, async (row) => {
        const have = countSpokenWords(row.sec.text)
        const need = Math.max(80, per - have)
        try {
          const next = await rewriteSection(io, {
            topic: run.settings.topic + `\n\nThis is item ${row.index + 1} of ${want}. ` + (have > 40 ? `Keep every sentence already written. Then CONTINUE with about ${need} more spoken words. Do not restart. Do not recap.` : `Write about ${per} spoken words of narration. Do not summarize.`),
            section_id: row.sec.id,
            heading: row.sec.heading,
            text: row.sec.text,
            full_script: String(data.full_script || '').slice(0, 2500),
            target_words: per,
          })
          if (next) data.sections[row.index] = { ...row.sec, text: trimSpokenText(stitchSectionText(row.sec.text, next), per) }
        } catch (_) {}
      })
      data = rebuildFullScript(data)
    }
    run.script = data
    const words = scriptWordCount(data)
    if (words >= target || run.expandPasses >= MAX_EXPAND_PASSES) {
      run.script = dropRepeatedHook(capScriptToTarget(data, target)) // no repeated hook at the end
      // Lengthening after a short narration: the hook and title are already done, so record again.
      run.stage = run.relengthen ? 'media' : 'hook'
      run.relengthen = false
    }
  },

  async hook(run, io) {
    const script = run.script
    const sec = script?.sections?.[0]
    run.stage = 'title'
    if (!sec?.text) return
    const before = scoreHook(openingOf(script))
    run.hookScore = before
    // A Short's first part can be its whole script, which was just written around its hook.
    if (before.verdict !== 'WEAK' || isShortLength(run.settings.durationSeconds)) return
    say(run, 'script', 'working', 'Sharpening the opening hook')
    try {
      const next = String(await rewriteSection(io, {
        topic: run.settings.topic + '\n\n' + hookRewriteInstruction(run.settings.topic),
        section_id: sec.id, heading: sec.heading, text: sec.text,
        full_script: String(script.full_script || '').slice(0, 2500),
        target_words: countSpokenWords(sec.text),
      }) || '').trim()
      if (!next || countSpokenWords(next) < countSpokenWords(sec.text) * 0.6) return
      const candidate = rebuildFullScript({ ...script, sections: [{ ...sec, text: next }, ...script.sections.slice(1)] })
      if (scriptWordCount(candidate) > maxScriptWords(script, scriptTarget(run))) return // a better hook isn't worth a longer video
      const after = scoreHook(openingOf(candidate))
      if (after.score > before.score) { run.script = candidate; run.hookScore = after }
    } catch (_) {}
  },

  async title(run, io) {
    const s = run.script
    const hook = run.hookScore && run.hookScore.verdict !== 'WEAK' ? ` · ${String(run.hookScore.verdict).toLowerCase()} hook` : ''
    say(run, 'script', 'done', `${scriptWordCount(s).toLocaleString('en-US')} words${hook}`)
    say(run, 'title', 'working', 'Writing 5 title options from the script')
    try {
      const out = await io.call('self', 'POST', '/api/youtube/titles', { topic: run.settings.topic, hook: openingOf(s, 2), script: scriptText(s).slice(0, 6000), script_title: s.title || '' }, { timeoutMs: 30000 })
      const titles = Array.isArray(out?.titles) ? out.titles.filter((t) => t && t.title) : []
      if (titles.length) {
        run.script = { ...s, working_title: s.working_title || s.title || '', title: titles[0].title, title_options: titles }
        say(run, 'title', 'done', 'Picked: ' + titles[0].title)
      } else say(run, 'title', 'idle', "Kept the script's title")
    } catch (e) {
      if (hostStopped(e)) throw e
      say(run, 'title', 'idle', "Kept the script's title")
    }
    run.stage = 'retention'
  },

  /** Retention check on the script before narration: rewrite the parts it flags (one round per step). */
  async retention(run, io) {
    run.stage = 'media'
    if (run.settings?.script?.text) return // the creator's own script is left as written
    if (isShortLength(run.settings.durationSeconds)) return // its checks are for long videos (re-hooks, a roadmap)
    try {
      const out = await improveScriptRetention(run.script, {
        rounds: 1,
        targetWords: scriptTarget(run),
        onStatus: (msg) => say(run, 'script', 'working', msg),
        rewrite: (sec, note, targetWords) => rewriteSection(io, {
          topic: run.settings.topic + '\n\nImprove how well this part keeps viewers watching. ' + note + ' Return only the narration for this one part.',
          section_id: sec.id, heading: sec.heading, text: sec.text,
          full_script: String(run.script.full_script || '').slice(0, 2500),
          target_words: targetWords,
        }),
      })
      run.retentionPre = { before: out.before, after: out.after, fixed: out.fixed }
      if (out.fixed) {
        run.script = rebuildFullScript(out.script)
        say(run, 'script', 'done', `Retention check ${out.before} → ${out.after}/100 after rewriting ${out.fixed} part${out.fixed === 1 ? '' : 's'}`)
      }
    } catch (_) {}
  },

  /** Narration + timing, one Railway media job per chunk (each under the TTS cap), polled within the step. */
  async media(run, io) {
    const st = run.settings
    if (!run.mediaChunks) {
      run.mediaChunks = splitScriptForMedia({ ...run.script, topic: st.topic, aspect: st.aspect, voice_id: st.voiceId }, TTS_CHUNK_CHARS)
      run.mediaIdx = 0
      run.mediaJobs = []
    }
    const extras = facelessMediaPayloadExtras(st.durationId, st.durationSeconds, st.wpm)
    const voiceOpts = st.voiceSettings || {}
    const budget = io.now() + (io.budgetMs || 200000)
    while (run.mediaIdx < run.mediaChunks.length && io.now() < budget) {
      const chunk = run.mediaChunks[run.mediaIdx]
      const label = run.mediaChunks.length > 1 ? `Recording the narration (part ${run.mediaIdx + 1} of ${run.mediaChunks.length})` : 'Recording the narration'
      if (!run.mediaJobId) {
        say(run, 'voice', 'working', label)
        let started
        try { started = await io.call('gate', 'POST', '/api/faceless/media', {
          script: {
            title: chunk.title || run.script.title, topic: chunk.topic || st.topic, full_script: chunk.full_script,
            keywords: chunk.keywords || run.script.keywords || [], sections: chunk.sections || [], aspect: st.aspect,
            voice_id: st.voiceId, voice_settings: voiceOpts.voice_settings,
            duration_id: extras.duration_id, duration_seconds: extras.duration_seconds, target_words: extras.target_words,
          },
          voice_id: st.voiceId, aspect: st.aspect, ...extras, ...voiceOpts,
          scene_pace: st.visual?.pace || 'normal',
          // The first part asks for the whole video's credits up front.
          // A re-record of a short narration: the short one's credits go back (lib/gate-run.js).
          ...(run.mediaIdx === 0 && run.replaceJobs?.length ? { replaces: run.replaceJobs } : {}),
          ...(run.mediaIdx === 0 ? { credits_needed: estimateVideoCredits({
            seconds: st.durationSeconds,
            pace: st.visual?.pace,
            mode: visualStyleById(st.visual?.style) ? st.visual?.mode : 'cheapest',
            character: !!st.visual?.characterUrl,
            style: st.visual?.style,
            look: st.visual?.look?.note,
            tier: run.tier || '',
          }).total } : {}),
        }) } catch (e) {
          if (!busyBeforeStart(e)) throw e
          await io.sleep(BUSY_PAUSE_MS)
          continue
        }
        const { jobId } = started
        if (!jobId) throw new Error('The narration job did not start.')
        run.mediaJobId = jobId
        if (run.mediaIdx === 0) run.replaceJobs = null // given back once, with the first new part
        await io.checkpoint?.()
      }
      const job = await checkJob(io, `/api/faceless/media/${run.mediaJobId}`)
      if (!job) continue
      if (job.status === 'processing' || job.status === 'queued') {
        // Stalled: the same step and progress for 8 minutes.
        const key = `${run.mediaJobId}|${job.status}|${job.step || ''}|${job.progress ?? ''}`
        if (run.mediaSeen?.key !== key) run.mediaSeen = { key, at: io.now() }
        else if (io.now() - run.mediaSeen.at > NARRATION_STALL_MS) { run.mediaJobId = ''; run.mediaSeen = null; throw new Error(NARRATION_STALLED) }
        say(run, 'voice', 'working', job.step || label)
        await io.sleep(3000)
        continue
      }
      if (job.status === 'error') {
        // Its credits come back; the server checks with Railway that it really failed.
        try { await io.call('gate', 'POST', '/api/faceless/media/refund', { jobId: run.mediaJobId }) } catch (_) {}
        run.mediaJobId = ''
        throw new Error(job.error || 'The narration failed.')
      }
      run.mediaJobs.push(job)
      run.mediaIds = [...(run.mediaIds || []), run.mediaJobId]
      run.mediaJobId = ''
      run.mediaIdx++
    }
    if (run.mediaIdx < run.mediaChunks.length) return // keep going next step
    let ready = run.mediaJobs.length === 1 ? run.mediaJobs[0] : mergeMediaJobs(run.mediaJobs)
    const parts = voiceoverPlaylist(ready)
    if (parts.length > 1) ready = { ...ready, voiceover_url: parts[0], voiceover_urls: parts }
    run.mediaJobs = [] // merged into run.media; keep the record small
    // The narrator read faster than the script was sized for: lengthen it at the pace they really read and
    // record again (once), before any scenes are drawn, so the video comes out the length that was asked for.
    const dur = Number(ready.duration) || 0
    if (!run.lengthened && dur && st.durationSeconds && isMateriallyShort(dur, st.durationSeconds)) {
      const pace = measuredPace(scriptWordCount(run.script), dur)
      if (pace) {
        run.lengthened = true
        run.relengthen = true
        st.wpm = cleanPace(pace)
        const brief = run.payload?.brief
        run.payload = facelessScriptPayload({ topic: st.topic, aspect: st.aspect, durationId: st.durationId, durationSeconds: st.durationSeconds, wpm: st.wpm })
        if (brief) run.payload.brief = brief
        run.replaceJobs = (run.mediaIds || []).slice(0, 8)
        run.mediaIds = []
        run.mediaChunks = null
        run.expandPasses = 0
        run.stage = 'expand'
        say(run, 'voice', 'working', `Narration came out ${Math.round(dur)}s, so the script is getting longer to reach ${st.durationSeconds}s`)
        return
      }
    }
    run.media = ready
    say(run, 'voice', 'done', `Narration ready · ${Math.round(Number(ready.duration) || 0)}s`)
    run.stage = !visualStyleById(st.visual.style) ? 'render' : usesFilm(st.visual) ? 'film_plan' : 'scenes_plan'
  },

  /** The film look (lib/film.js): cut on the words, then plan the whole film, one saved step at a time. */
  async film_plan(run, io) {
    const vis = run.settings.visual
    const film = run.film || (run.film = { cuts: cutShots({ words: run.media?.words, text: scriptText(run.script), duration: run.media?.duration, pace: vis.pace }) })
    if (!film.cuts.length) { run.film = null; run.stage = 'scenes_plan'; return }
    const step = !film.bible ? 'bible' : !film.list ? 'list' : 'shots'
    say(run, 'agent', 'working', { bible: 'Designing the characters, places and objects', list: `Planning ${film.cuts.length} shots`, shots: `Directing ${film.cuts.length} shots` }[step])
    try {
      const out = await io.call('self', 'POST', '/api/youtube/film', {
        step, cuts: cutsToPlan(film.cuts), topic: run.settings.topic || run.script?.title || '', style: vis.style, aspect: run.settings.aspect,
        ...(vis.characterUrl ? { character: vis.characterDesc, character_url: vis.characterUrl } : {}),
        ...(film.bible ? { bible: film.bible } : {}), ...(step === 'shots' ? { list: film.list } : {}),
      }, { timeoutMs: 240000 })
      if (!out?.[step]) throw new Error('The film planner returned nothing')
      run.planTries = 0
      if (step !== 'shots') { film[step] = out[step]; return }
      run.scenes = filmScenes(film.cuts, out.shots).map((sc) => ({ ...sc, image: '', clip: '', job: null, tries: 0 }))
    } catch (e) {
      if (hostStopped(e)) throw e
      run.planTries = (run.planTries || 0) + 1
      if (run.planTries < 3) { await io.sleep(BUSY_PAUSE_MS); return }
      // Nothing has been drawn or charged for yet, so it is made in the look videos had before.
      run.planTries = 0
      run.film = null
      run.stage = 'scenes_plan'
      return
    }
    run.videoModel = SCENE_ANIMATION_MODEL
    run.film = { bible: film.bible, refs: bibleItems(film.bible).map((x) => ({ name: x.name, kind: x.kind, url: x.url || '', job: null, tries: 0 })) }
    run.stage = 'film_refs'
  },

  /** Draw every character, place and object once. Shots are drawn from these. */
  async film_refs(run, io) {
    const { bible, refs } = run.film
    const items = bibleItems(bible)
    const request = (r) => filmPictureRequest({ item: items.find((x) => x.name === r.name && x.kind === r.kind), bible, style: run.settings.visual.style, aspect: run.settings.aspect })
    const done = await drawPictures(run, io, refs, { request, url: 'url', timeoutMs: IMAGE_TIMEOUT_MS, note: (n) => `Drawing the characters and places (${n} of ${refs.length})` })
    if (!done) return
    if (!refs.some((r) => r.url)) throw new Error(run.drawStopped || 'The characters and places could not be drawn.')
    for (const r of refs) {
      const x = bible[r.kind].find((y) => y.name === r.name)
      if (x) x.url = r.url // one that failed is drawn from its description instead
    }
    run.film = { bible }
    run.stage = 'scenes_draw'
  },

  async scenes_plan(run, io) {
    const vis = run.settings.visual
    const style = visualStyleById(vis.style)
    const scenes = planScenes({ text: scriptText(run.script), duration: Number(run.media?.duration) || 0, pace: vis.pace, mode: vis.mode, style: vis.style })
    if (!style || !scenes.length) { run.stage = 'render'; return }
    // A documentary looks for real footage first (the footage stage); only shots with none are drawn.
    if (usesFootage(vis.style)) {
      run.scenes = scenes.map((sc) => ({ i: sc.i, start: sc.start, end: sc.end, text: sc.text, animate: false, prompt: sc.text, motion: '', image: '', clip: '', job: null, tries: 0, found: false }))
      run.stage = 'footage'
      return
    }
    say(run, 'agent', 'working', `Planning ${scenes.length} scenes in ${style.name}`)
    let prompts = {}
    let motions = {}
    try {
      const plan = await io.call('self', 'POST', '/api/youtube/scenes', { scenes: scenes.map((x) => ({ i: x.i, text: x.text })), topic: run.settings.topic || run.script?.title || '', style: style.name, character: vis.characterDesc || '' }, { timeoutMs: 120000 })
      prompts = Object.fromEntries((plan?.scenes || []).map((x) => [x.i, x.prompt]))
      motions = Object.fromEntries((plan?.scenes || []).map((x) => [x.i, x.motion || '']))
    } catch (e) {
      if (hostStopped(e)) throw e
      // Scenes drawn straight from the narration look poor: ask the planner again before settling for that.
      run.planTries = (run.planTries || 0) + 1
      if (run.planTries < 3) { await io.sleep(BUSY_PAUSE_MS); return }
    }
    run.videoModel = SCENE_ANIMATION_MODEL // every mode animates with Hailuo, Cinematic included
    run.scenes = scenes.map((sc) => ({ i: sc.i, start: sc.start, end: sc.end, text: sc.text, animate: !!sc.animate, prompt: prompts[sc.i] || sc.text, motion: motions[sc.i] || '', image: '', clip: '', job: null, tries: 0 }))
    run.stage = 'scenes_draw'
  },

  /** A documentary: real footage for each shot, one batch per step (lib/documentary.js). */
  async footage(run, io) {
    const todo = run.scenes.filter((s) => !s.found)
    if (!todo.length) {
      // At most a third of the shots are drawn, as quoted; the rest without footage borrow real footage.
      const real = (s) => s.clip || (s.credit && s.image) || ''
      const capped = capDrawn(run.scenes.map((s) => ({ i: s.i, url: real(s), kind: s.clip ? 'clip' : 'photo', thumb: s.thumb || '', key: s.footageKey || '', title: s.footageTitle || '', credit: s.credit || '', start: s.clipStart || 0, seconds: s.clipSeconds || 0, map: !!s.map, alts: s.alts || [] })), drawCap(run.scenes.length, run.settings.durationSeconds))
      // A borrowed Commons picture is copied into our storage first; one that can't be shows a neighbour's picture.
      for (const [i, b] of Object.entries(capped.borrow)) {
        if (b.url || !b.open) continue
        let url = ''
        try { url = (await io.call('self', 'POST', '/api/youtube/documentary', { resolve: b.open }, { timeoutMs: 60000 }))?.url || '' } catch (e) { if (hostStopped(e)) throw e }
        if (url) b.url = url
        else { delete capped.borrow[i]; capped.skip.push(Number(i)) }
      }
      for (const sc of run.scenes) {
        const b = capped.borrow[sc.i]
        if (b?.kind === 'clip') { sc.clip = b.url; sc.clipSeconds = b.seconds || 0; sc.clipStart = b.start || 0; sc.credit = b.credit; sc.footageKey = b.key; sc.thumb = b.thumb; delete sc.map }
        else if (b) { sc.image = b.url; sc.credit = b.credit; sc.footageKey = b.key; sc.thumb = b.thumb; delete sc.map }
        if (capped.skip.includes(sc.i)) sc.noDraw = true
      }
      run.planTries = 0
      run.stage = 'scenes_draw'
      return
    }
    const batch = todo.slice(0, DOC_BATCH)
    const used = run.scenes.flatMap((s) => [s.footageKey, s.clip, s.credit && s.image]).filter(Boolean)
    say(run, 'agent', 'working', `Finding real footage (${run.scenes.length - todo.length} of ${run.scenes.length} shots)`)
    let out
    try {
      out = await io.call('self', 'POST', '/api/youtube/documentary', {
        shots: batch.map((s) => ({ i: s.i, text: s.text, seconds: s.end - s.start })),
        topic: run.settings.topic || run.script?.title || '', aspect: run.settings.aspect, used,
      }, { timeoutMs: 280000 })
    } catch (e) {
      if (hostStopped(e)) throw e
      run.planTries = (run.planTries || 0) + 1
      if (run.planTries < 3) { await io.sleep(BUSY_PAUSE_MS); return }
      out = null // three failures: these shots are drawn instead
    }
    run.planTries = 0
    const got = Object.fromEntries((out?.shots || []).map((r) => [r.i, r]))
    for (const sc of batch) {
      const r = got[sc.i]
      sc.found = true
      if (r?.kind === 'clip' && r.url) { sc.clip = r.url; sc.clipSeconds = Number(r.seconds) || 0; sc.clipStart = Number(r.start) || 0; sc.credit = r.credit || 'Footage'; sc.footageKey = r.key || ''; sc.thumb = r.thumb || ''; sc.footageTitle = r.title || '' }
      else if (r?.kind === 'photo' && r.url) { sc.image = r.url; sc.credit = r.credit || 'Footage'; sc.footageKey = r.key || ''; sc.footageTitle = r.title || '' }
      else if (r?.picture) { sc.prompt = r.picture; if (r.map) sc.map = true }
      // Other good finds for this shot, kept for swapping in the editor.
      if (Array.isArray(r?.alts) && r.alts.length) sc.alts = r.alts.slice(0, 5)
    }
    await io.checkpoint?.()
  },

  /** Submit fal image jobs in batches and collect them; a step ends when the time budget runs out. */
  async scenes_draw(run, io) {
    const vis = run.settings.visual
    const style = visualStyleById(vis.style)
    const refs = vis.characterUrl ? [vis.characterUrl] : []
    const shots = run.film ? run.scenes.map(sceneShot) : null
    const request = (sc) => (run.film
      ? filmPictureRequest({ shot: sceneShot(sc), shots, bible: run.film.bible, style: style.id, aspect: run.settings.aspect })
      : {
        // A documentary's map shot is drawn as a map, with only the place names the planner listed.
        prompt: sc.map ? mapImagePrompt({ ...mapFromSceneText(sc.prompt), aspect: run.settings.aspect }) : sceneImagePrompt({ scene: sc.prompt, style: style.id, character: vis.characterDesc, aspect: run.settings.aspect, look: vis.look?.note }),
        model: sceneImageModelFor(refs.length > 0 && !sc.map), aspect_ratio: run.settings.aspect, quality: '1K', resolution: '1K', num_images: 1, scene: true,
        ...((usesFootage(vis.style) ? (Number(run.media?.duration) || 0) > 90 : longStills(Number(run.media?.duration) || 0, vis.mode)) ? { still_video: true } : {}),
        ...(refs.length && !sc.map ? { image_urls: refs } : {}),
      })
    // A documentary's footage shots need no picture.
    // (Nor does a shot over its drawing cap: it shows a neighbour's picture.)
    const done = await drawPictures(run, io, run.scenes.filter((s) => !s.clip && !s.noDraw), {
      request, url: 'image', timeoutMs: run.film ? FILM_IMAGE_TIMEOUT_MS : IMAGE_TIMEOUT_MS,
      note: (n) => `Drawing scene ${n} of ${run.scenes.length} (${style.name})`,
    })
    if (!done) return
    // Scenes that still failed borrow from nearby drawn scenes in rotation (never one frame on repeat),
    // and a borrowed picture isn't animated.
    // (A documentary's footage shots are left out: they have their clip.)
    const stills = run.scenes.filter((s) => !s.clip)
    const gaps = fillSceneGaps(stills.map((s) => s.image))
    stills.forEach((s, k) => { if (gaps.filled.has(k)) { s.image = gaps.images[k]; s.animate = false } })
    if (!run.scenes.some((s) => s.image || s.clip)) throw new Error(run.drawStopped || 'No scene images came back.')
    run.scenes.forEach((s) => { s.tries = 0; s.job = null })
    run.stage = run.scenes.some((s) => s.animate) ? 'scenes_animate' : 'compose'
  },

  async scenes_animate(run, io) {
    const model = videoModelById(run.videoModel || SCENE_ANIMATION_MODEL)
    const secondsFor = (sc) => (run.film ? filmClipSeconds(sc) : videoDurationFor(model, sc.end - sc.start))
    const todo = () => run.scenes.filter((s) => s.animate && !s.clip && s.tries < 2)
    const total = run.scenes.filter((s) => s.animate).length
    const budget = io.now() + (io.budgetMs || 200000)
    while (io.now() < budget && todo().length) {
      const inFlight = todo().filter((s) => s.job)
      let sent = 0
      for (const sc of todo().filter((s) => !s.job).slice(0, Math.max(0, Math.min(VIDEO_BATCH - inFlight.filter((s) => !s.job.upscaling).length, CLIPS_IN_FLIGHT - inFlight.length)))) {
        try {
          const start = await io.call('self', 'POST', '/api/generate/image', {
            kind: 'video', model: model.id,
            prompt: run.film
              ? shotMotionPrompt({ shot: sceneShot(sc), style: run.settings.visual.style })
              : sceneMotionPrompt({ scene: sc.prompt, motion: sc.motion, style: run.settings.visual.style, look: run.settings.visual.look?.note }),
            aspect: run.settings.aspect, duration: secondsFor(sc), generate_audio: false,
            image_urls: [sc.image], scene: true,
          }, { timeoutMs: 30000 })
          sc.clipSeconds = secondsFor(sc)
          if (start?.urls?.[0]) sc.clip = start.urls[0]
          else if (start?.statusUrl) sc.job = { statusUrl: start.statusUrl, responseUrl: start.responseUrl, handle: start.handle || '', at: io.now() }
          else sc.tries++
          sent++
        } catch (e) {
          if (hostStopped(e)) throw e
          if (busyBeforeStart(e) && (run.busyRounds = (run.busyRounds || 0) + 1) < MAX_BUSY_ROUNDS) break // the next round asks again
          sc.tries++
          if (e?.status === 402) { sc.tries = 9 } // no credits for motion: keep the still
        }
      }
      if (sent) await io.checkpoint?.()
      let stopped = null
      await pool(todo().filter((s) => s.job), 8, async (sc) => {
        try {
          const { upscaling, ...job } = sc.job
          const st = await io.call('self', 'POST', '/api/generate/image-status', job, { timeoutMs: 25000 })
          if (st?.done && st.urls?.[0]) { sc.clip = st.urls[0]; sc.job = null }
          // Still queued or being made: it is paid for, so never buy it twice. In the end, keep the still.
          else if (io.now() - sc.job.at > STATUS_GIVE_UP_MS) { sc.job = null; sc.tries = 9 }
          else if (st?.upscaling) sc.job.upscaling = true // its place can go to the next clip
        } catch (e) {
          if (hostStopped(e)) { stopped = e; return }
          if (e?.status === 422) { sc.job = null; sc.tries++ } // fal says it failed; its credits went back
          else if (io.now() - sc.job.at > STATUS_GIVE_UP_MS) { sc.job = null; sc.tries = 9 }
        }
      })
      if (stopped) throw stopped
      say(run, 'agent', 'working', `Animating scene ${run.scenes.filter((s) => s.animate && (s.clip || s.tries >= 2)).length} of ${total}`)
      if (todo().length) await io.sleep(4000)
    }
    if (todo().length) return
    run.stage = 'compose'
  },

  /**
   * Join the scenes into the render's timeline, in at most 20 pieces (lib/scene-join.js says why).
   * The plan and its fal jobs are saved on the run, so each is started once and checked across steps.
   */
  async compose(run, io) {
    const styleName = visualStyleById(run.settings.visual.style)?.name || ''
    // A documentary's footage files are checked once before joining; any that no longer download are replaced
    // by the shot's next kept find or a nearby picture (one broken link used to fail the whole video).
    if (!run.composePlan?.tasks && usesFootage(run.settings.visual.style) && !run.footageChecked) {
      run.footageChecked = true
      try {
        const call = (body) => io.call('self', 'POST', '/api/youtube/documentary', body, { timeoutMs: 120000 })
        const links = run.scenes.filter((s) => s.credit).map((s) => s.clip || s.image).filter(Boolean)
        const bad = links.length ? (await call({ check: links }))?.bad || [] : []
        if (bad.length) {
          await repairFootage(run.scenes, bad, {
            ok: async (url) => !((await call({ check: [url] }))?.bad || []).length,
            resolve: async (alt) => (await call({ resolve: alt }))?.url || '',
            fill: fillSceneGaps,
          })
        }
      } catch (e) { if (hostStopped(e)) throw e }
      return // saved, then joined next step
    }
    if (!run.composePlan?.tasks) { // none yet, or one saved by an older version
      run.composePlan = planJoin(run.scenes, { aspect: run.settings.aspect, viaFrames: usesFootage(run.settings.visual.style) })
      run.composeStartedAt = io.now()
    }
    const call = (body) => io.call('self', 'POST', '/api/youtube/compose', body, { timeoutMs: 60000, idempotent: !!body.id })
    const budget = io.now() + (io.budgetMs || 200000)
    for (;;) {
      if (io.now() - (run.composeStartedAt || io.now()) > COMPOSE_TIMEOUT_MS) throw new Error(STAGE_TIMEOUT_TEXT.compose)
      const at = await stepJoin(run.composePlan, call, io.now())
      if (at.finished) break
      say(run, 'agent', 'working', at.total > 1 ? `Joining the scenes (${at.done} of ${at.total})` : 'Joining the scenes')
      if (io.now() >= budget) return // keep going next step
      await io.sleep(4000)
    }
    const timeline = timelineFromJoin(run.composePlan, { styleName, model: run.videoModel })
    run.composePlan = null
    run.timeline = timeline
    run.media = { ...run.media, timeline, clips: timeline, broll_source: 'ai', scene_count: run.scenes.length }
    const anim = run.scenes.filter((s) => s.clip).length
    const real = run.scenes.filter((s) => s.credit).length
    say(run, 'agent', 'done', usesFootage(run.settings.visual.style)
      ? `${run.scenes.length} shots, ${real} of them real footage`
      : `${run.scenes.length} scenes in ${styleName}${anim ? `, ${anim} animated` : ''}`)
    run.stage = 'render'
  },

  async render(run, io) {
    const st = run.settings
    const media = run.media || {}
    if (!run.renderJobId) {
      say(run, 'editor', 'working', 'Cutting the video together')
      let voiceoverUrl = run.joinedVoiceover || voiceoverPlaylist(media)[0] || ''
      const parts = voiceoverPlaylist(media)
      if (!voiceoverUrl) throw new Error('The narration is missing.')
      if (parts.length > 1 && !run.joinedVoiceover) {
        try {
          const merged = await io.call('gate', 'POST', '/api/media/concat', { urls: parts }, { timeoutMs: 120000 })
          voiceoverUrl = merged?.url || merged?.file?.url || merged?.public_url || voiceoverUrl
          run.joinedVoiceover = voiceoverUrl
          return // saved first: joining, timing captions and rendering together can outlast one step
        } catch (e) {
          if (hostStopped(e)) throw e
          // Part 1 alone must never be kept as the whole narration.
          run.concatTries = (run.concatTries || 0) + 1
          if (run.concatTries < 4) { await io.sleep(BUSY_PAUSE_MS); return }
        }
      }
      // Captions need word timings. The narration often comes back without them (then the video had
      // no subtitles at all): time them by transcribing the narration first, like the in-tab render does.
      if (st.captions !== false && !run.captionsTimed && !captionWordsEnough(run.media?.words, run.script)) {
        const done = await timeCaptionWords(run, io, voiceoverUrl)
        run.captionsTimed = done // once, even when few words came back
        return // still transcribing, or just done: save, then carry on next step
      }
      let started
      try { started = await io.call('gate', 'POST', '/api/faceless/render', {
        voiceover_url: voiceoverUrl,
        voiceover_urls: parts.length > 1 ? parts : undefined,
        duration: media.duration,
        duration_id: st.durationId,
        duration_seconds: st.durationSeconds,
        words: st.captions === false ? [] : (run.media?.words || []).map((w) => (st.captionUpper ? { ...w, word: String(w.word || w.text || '').toUpperCase(), ...(w.text != null ? { text: String(w.text).toUpperCase() } : {}) } : w)),
        timeline: media.timeline || [],
        aspect: media.aspect || st.aspect,
        caption: st.caption || undefined,
        music: st.music,
      }) } catch (e) {
        if (!temporaryError(e) || (run.renderTries || 0) >= 3) throw e
        run.renderTries = (run.renderTries || 0) + 1
        await io.sleep(BUSY_PAUSE_MS)
        return
      }
      if (!started?.jobId) throw new Error('The render did not start.')
      run.renderJobId = started.jobId
      return // saved before waiting on it, so a step that is cut short never renders twice
    }
    const budget = io.now() + (io.budgetMs || 200000)
    while (io.now() < budget) {
      const job = await checkJob(io, `/api/faceless/render/${run.renderJobId}`)
      if (!job) continue
      run.renderProgress = Number(job.progress) || run.renderProgress
      if (job.status === 'queued' || job.status === 'processing') {
        say(run, 'editor', 'working', `${job.step || 'Rendering'}${run.renderProgress ? ` · ${Math.round(run.renderProgress)}%` : ''}`)
        await io.sleep(4000)
        continue
      }
      if (job.status === 'error') throw new Error(job.error || 'The render failed.')
      say(run, 'editor', 'working', 'Render finished, getting the video ready')
      run.stage = 'save'
      return
    }
  },

  /** Keep the finished MP4 online, with a lasting link. */
  async save(run, io) {
    const title = run.script?.title || run.settings.topic || 'video'
    let url
    try { url = await io.saveRender(run.renderJobId, title) } catch (e) {
      // The video is finished: a failed copy is worth several more tries.
      if (!temporaryError(e) || (run.saveTries || 0) >= 5) throw e
      run.saveTries = (run.saveTries || 0) + 1
      await io.sleep(BUSY_PAUSE_MS * 2)
      return
    }
    run.videoUrl = url || ''
    // A channel that uploads to YouTube by itself gets its thumbnail drawn here, while the run still has the
    // creator's sign-in (lib/youtube-auto.js uploads later, often with nobody signed in). Shorts don't use one.
    if (url && run.ytThumb && run.settings?.aspect !== '9:16') { run.stage = 'thumb'; return }
    videoReady(run, io)
  },

  /**
   * The YouTube thumbnail, drawn and charged the same way as the one the app draws after a video. It never fails
   * the video: after two tries or six minutes it carries on without one, and YouTube picks a frame.
   */
  async thumb(run, io) {
    const t = run.thumbJob || {}
    const giveUp = (why) => { if (why) say(run, 'editor', 'idle', why); run.thumbJob = null; videoReady(run, io) }
    try {
      if (!t.statusUrl && !t.url) {
        if ((run.thumbTries || 0) >= 2) return giveUp('No thumbnail this time: YouTube will pick a frame')
        run.thumbTries = (run.thumbTries || 0) + 1
        say(run, 'editor', 'working', 'Drawing the thumbnail for YouTube')
        const { body } = await thumbnailRequest(run, { falKey: io.falKey || '' })
        const start = await io.call('self', 'POST', '/api/generate/image', body, { timeoutMs: 60000 })
        if (start?.urls?.[0]) t.url = start.urls[0]
        else if (start?.statusUrl) Object.assign(t, { statusUrl: start.statusUrl, responseUrl: start.responseUrl, handle: start.handle || '', at: io.now() })
        else return giveUp('')
        t.prompt = body.prompt
        t.refs = body.image_urls || []
        t.aspect = body.aspect_ratio
        run.thumbJob = t
        await io.checkpoint?.()
      }
      const until = io.now() + Math.min(io.budgetMs || 150000, 150000)
      while (!t.url && io.now() < until) {
        await io.sleep(4000)
        try {
          const st = await io.call('self', 'POST', '/api/generate/image-status', { statusUrl: t.statusUrl, responseUrl: t.responseUrl, handle: t.handle }, { timeoutMs: 28000 })
          if (st?.done && st.urls?.[0]) t.url = st.urls[0]
        } catch (e) {
          if (hostStopped(e)) throw e
          if (e?.status === 422) { run.thumbJob = null; return } // it failed and its cost went back: the next step tries once more
        }
      }
      if (!t.url) {
        if (io.now() - (t.at || 0) > 6 * 60 * 1000) return giveUp('The thumbnail took too long: YouTube will pick a frame')
        return // still drawing: the next step looks again
      }
      let url = t.url
      try {
        const pack = await io.call('self', 'POST', '/api/generate/image-save', { url, prompt: t.prompt || '', model: THUMB_MODEL, aspect_ratio: t.aspect || '16:9', quality: '2K', reference_images: t.refs || [] }, { timeoutMs: 60000 })
        url = pack?.items?.[0]?.storage_url || url
      } catch (_) {}
      run.thumbUrl = url
      run.thumbJob = null
      say(run, 'editor', 'done', 'Thumbnail ready')
      videoReady(run, io)
    } catch (e) {
      if (hostStopped(e)) throw e
      // Out of credits, or anything else: the video is finished either way.
      giveUp(e?.status === 402 ? 'No credits left for a thumbnail: YouTube will pick a frame' : 'The thumbnail could not be drawn: YouTube will pick a frame')
    }
  },
}

function videoReady(run, io) {
  run.status = 'done'
  run.stage = 'done'
  run.finishedAt = io.now()
  say(run, 'editor', 'done', run.videoUrl ? 'Your video is ready' : 'Your video was rendered, but its link is missing. Try again.')
}

/** Do one bounded step. Never throws: failures land in run.status = 'error'. */
/** True when the narration came back with word timings for most of the script (enough for captions). */
export function captionWordsEnough(words, script) {
  const have = (Array.isArray(words) ? words : []).filter((w) => String(w?.word || w?.text || '').trim()).length
  const s = script || {}
  const want = countSpokenWords(s.full_script || (s.sections || []).map((x) => x?.text || '').join(' '))
  return have >= Math.max(5, Math.round(want * 0.3))
}

/**
 * Time the captions by transcribing the (joined) narration. Runs across steps: starts the job, then
 * checks on it each step. Resolves true when the words are on run.media (or it gave up and the video
 * renders without captions), false while still waiting.
 */
export async function timeCaptionWords(run, io, voiceoverUrl) {
  // When the narration can't be transcribed, the captions are timed from the script spread over the narration,
  // as the in-tab render does. Before (Dec 2026) the video was rendered with no captions at all, and they only
  // appeared after picking a look in the editor and rendering again.
  const giveUp = (why) => {
    run.captionJob = null
    run.captionsSkipped = why
    const words = estimateWordsFromText(scriptText(run.script), Number(run.media?.duration) || 0)
    if (words.length) run.media = { ...(run.media || {}), words }
    say(run, 'editor', 'working', words.length ? 'Timing the captions from the script' : 'Rendering without captions (' + why + ')')
    return true
  }
  if (run.captionsSkipped) return true
  try {
    if (!run.captionJob) {
      say(run, 'editor', 'working', 'Timing the captions')
      const start = await io.call('gate', 'POST', '/api/transcribe', { file_url: voiceoverUrl }, { timeoutMs: 60000 })
      const id = start?.job_id || start?.jobId || start?.id
      if (!id) return giveUp('transcription did not start')
      run.captionJob = { id, at: io.now() }
    }
    if (io.now() - run.captionJob.at > 15 * 60 * 1000) return giveUp('timing took too long')
    const budget = io.now() + Math.min(io.budgetMs || 200000, 150000)
    while (io.now() < budget) {
      const p = await checkJob(io, '/api/transcribe/' + run.captionJob.id)
      if (!p) continue
      const status = String(p?.status || '').toLowerCase()
      if (status === 'completed' || status === 'done') {
        const list = (p.words || []).filter((w) => String(w?.text || w?.word || '').trim())
        const maxEnd = Math.max(0, ...list.map((w) => Number(w.end) || 0))
        const div = maxEnd > 3600 ? 1000 : 1 // milliseconds or seconds
        const words = list.map((w) => ({ word: String(w.text || w.word).trim(), start: (Number(w.start) || 0) / div, end: (Number(w.end) || 0) / div }))
        if (words.length) run.media = { ...(run.media || {}), words }
        run.captionJob = null
        return words.length ? true : giveUp('no words found')
      }
      if (['error', 'failed', 'cancelled', 'canceled'].includes(status)) return giveUp('timing failed')
      await io.sleep(3000)
    }
    return false
  } catch (e) {
    if (hostStopped(e) || e?.cancelled) throw e
    if (temporaryError(e) && !run.captionJob && (run.captionTries || 0) < 3) {
      run.captionTries = (run.captionTries || 0) + 1
      await io.sleep(BUSY_PAUSE_MS)
      return false
    }
    return giveUp('timing failed')
  }
}

/** The run sat waiting (for a newer sign-in): none of its time limits count that. */
export function shiftRunClocks(run, ms) {
  const move = (o, k) => { if (o && Number(o[k]) > 0) o[k] += ms }
  move(run.stageClock, 'at')
  move(run, 'composeStartedAt')
  move(run.captionJob, 'at')
  for (const x of [...(run.scenes || []), ...(run.composePlan?.tasks || [])]) move(x.job, 'at')
}

/**
 * Which check this run should stop for now: 'script' before the narration is recorded, 'scenes' before any
 * scene is drawn, or ''. Only runs that asked for it (settings.review) stop; films plan their own shots.
 */
export function holdFor(run) {
  const review = run?.settings?.review || []
  const ok = run?.approved || {}
  if (run?.stage === 'media' && review.includes('script') && !ok.script && !run.mediaChunks && !run.mediaJobId && !run.media && !(run.mediaJobs || []).length) return 'script'
  if (run?.stage === 'scenes_draw' && review.includes('scenes') && !ok.scenes && !run.film && Array.isArray(run.scenes) && run.scenes.length && !run.scenes.some((x) => x.image || x.job || x.clip)) return 'scenes'
  return ''
}

/** The creator is done checking: carry on from where it stopped. */
export function continueHeld(run, now = Date.now()) {
  if (!run?.hold) return false
  run.approved = { ...(run.approved || {}), [run.hold]: true }
  say(run, 'manager', 'working', run.hold === 'script' ? 'Script approved, recording the narration' : 'Scenes approved, drawing them')
  run.hold = ''
  run.stageClock = null
  run.updated = now
  return true
}

export async function advanceRun(run, io) {
  if (!run || run.status !== 'running') return run
  const fn = STAGES[run.stage]
  if (!fn) { fail(run, 'manager', 'Unknown step: ' + run.stage); return run }
  // Waiting for the creator to check the script or scenes: nothing runs until they say go on (continueHeld).
  const hold = holdFor(run)
  if (hold) {
    if (run.hold !== hold) {
      run.hold = hold
      say(run, 'manager', 'waiting', hold === 'script' ? 'Waiting for you to check the script' : 'Waiting for you to check the scenes')
      run.updated = io.now()
    }
    return run
  }
  // When the current stage began, for its deadline.
  if (!run.stageClock || run.stageClock.stage !== run.stage) run.stageClock = { stage: run.stage, at: io.now() }
  const parts = run.stage === 'media' ? Math.max(1, Array.isArray(run.mediaChunks) ? run.mediaChunks.length : 1) : 1
  const limit = (STAGE_DEADLINES_MS[run.stage] || 0) * parts
  if (limit && io.now() - run.stageClock.at > limit) {
    fail(run, AGENT_OF[run.stage] || 'manager', STAGE_TIMEOUT_TEXT[run.stage])
    run.steps++
    run.updated = io.now()
    return run
  }
  run.nudge = false
  try {
    await fn(run, withRetry(io))
  } catch (e) {
    if (e?.cancelled) return run // the user stopped it: already marked
    const agent = AGENT_OF[run.stage] || 'manager'
    // 508: the host stopped this chain of steps calling itself (each step starts the next). The call never
    // ran, so nothing is lost: stop this chain here and let the open page start a fresh one. A run that
    // keeps hitting it is failed, so it can't wait forever.
    if (e?.status === 508 && (run.loopBreaks || 0) < MAX_LOOP_BREAKS) {
      run.loopBreaks = (run.loopBreaks || 0) + 1
      run.nudge = true
      run.steps++
      return run
    }
    if (e?.status === 508) fail(run, agent, 'The video stopped part-way. Press Try again and the team picks up from here.')
    else if (e?.status === 401) fail(run, agent, 'Your sign-in expired. Open TubeOps and the team will pick up from here.')
    else fail(run, agent, e?.message || String(e))
  }
  run.steps++
  run.updated = io.now()
  return run
}

/** What the Agents chat needs to draw progress, without the heavy fields. */
/**
 * A finished server video as the editor's saved project (the shape dashboard's fvSaveEditProject keeps),
 * so "Edit" works on videos made on the server. Null until the video is done.
 */
export function editRecord(run) {
  if (!run || run.status !== 'done' || !Array.isArray(run.scenes) || !run.scenes.length || !run.media) return null
  const m = run.media
  const sc = run.script || {}
  const aspect = run.settings?.aspect || '16:9'
  const style = visualStyleById(run.settings?.visual?.style)
  const music = run.settings?.music
  return {
    id: 'run-' + run.id,
    runId: run.id,
    savedAt: Date.now(),
    title: sc.title || run.settings?.topic || 'Video',
    thumb: (run.scenes.find((x) => x.image) || {}).image || '',
    thumbnail: null,
    renderUrl: /^https?:/.test(String(run.videoUrl || '')) ? run.videoUrl : '',
    aspect,
    voiceId: run.settings?.voiceId || '',
    preview: { musicId: music?.url ? 'server' : 'none', musicUrl: music?.url || '', musicVol: Number(music?.volume ?? 0.25) },
    script: { title: sc.title || '', title_options: sc.title_options || [], topic: sc.topic || run.settings?.topic || '', hook: sc.hook || '', full_script: sc.full_script || '', sections: (sc.sections || []).map((x, k) => ({ id: x.id || 's' + k, heading: x.heading || '', text: x.text || '' })) },
    media: { jobId: m.jobId || 'run-' + run.id, voiceover_url: m.voiceover_url || voiceoverPlaylist(m)[0] || '', voiceover_urls: voiceoverPlaylist(m), duration: m.duration, words: (m.words || []).slice(0, 12000), clips: m.clips, timeline: m.timeline, aspect: m.aspect || aspect, voice_id: m.voice_id, broll_source: m.broll_source },
    project: {
      style: style?.id || run.settings?.visual?.style || '',
      look: String(run.settings?.visual?.look?.note || ''),
      styleName: style?.name || '',
      videoModel: run.videoModel || '',
      aspect,
      edits: 0,
      ...(run.film?.bible ? { bible: run.film.bible } : {}),
      // The server's working fields (jobs, tries) stay behind.
      scenes: run.scenes.map((x) => {
        const { job, tries, found, footageKey, footageTitle, ...keep } = x
        return keep
      }),
    },
  }
}

export function publicRun(run) {
  if (!run) return null
  const drawn = run.scenes ? run.scenes.filter((s) => s.image).length : 0
  return {
    id: run.id,
    stage: run.stage,
    status: run.status,
    error: run.error,
    channel: run.settings?.channel || '',
    topic: run.settings?.topic || '',
    durationId: run.settings?.durationId || '',
    aspect: run.settings?.aspect || '16:9',
    crew: run.crew,
    log: run.log,
    script: run.script ? {
      title: run.script.title || '',
      options: Array.isArray(run.script.title_options) ? run.script.title_options : [],
      words: scriptWordCount(run.script) || 0,
      hook: run.hookScore?.verdict || '',
      sections: (run.script.sections || []).map((x) => ({ heading: x.heading || '', text: x.text || '' })),
    } : null,
    media: run.media ? { duration: Number(run.media.duration) || 0, voiceover: voiceoverPlaylist(run.media)[0] || '' } : null,
    scenes: run.scenes ? { total: run.scenes.length, drawn, real: run.scenes.filter((x) => x.credit && /^https?:/.test(String(x.image || x.thumb || ''))).map((x) => x.image || x.thumb).slice(0, 3), animTotal: run.scenes.filter((s) => s.animate).length, animated: run.scenes.filter((s) => s.clip).length, images: run.scenes.map((s) => s.image).filter(Boolean).slice(-24) } : null,
    // A documentary's sources line, for its YouTube description.
    ...(usesFootage(run.settings?.visual?.style) && run.scenes ? { credits: footageCredits(run.scenes) } : {}),
    ...(run.hold ? { hold: run.hold } : {}),
    ...(run.hold === 'scenes' && run.scenes ? { sceneList: run.scenes.map((x, n) => ({ n: n + 1, text: x.text, picture: x.prompt, animate: !!x.animate, seconds: Math.round(((x.end || 0) - (x.start || 0)) * 10) / 10 })) } : {}),
    renderProgress: run.renderProgress,
    videoUrl: run.videoUrl,
    ...(run.thumbUrl ? { thumbUrl: run.thumbUrl } : {}),
    startedAt: run.startedAt,
    finishedAt: run.finishedAt,
    updated: run.updated,
  }
}
