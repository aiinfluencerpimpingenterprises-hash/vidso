/**
 * The TubeOps MCP connector (Claude / ChatGPT custom connector at /mcp): the one thing the app sells,
 * AI videos for YouTube, done from a conversation. Create a channel (style, narrator, length), get
 * topic ideas, start a video on the server (lib/runs-api.js, the same run the app starts), follow it,
 * and get the finished video.
 *
 * Channels made here live on the server (`mcp-channels:<owner>` in lib/kv.js), because the app keeps
 * its own channels in the browser only, where a connector can't reach them.
 * The older connector tools (stock-footage videos, clips, thumbnails…) stay in lib/vidso-mcp.js, hidden.
 */
import { randomBytes } from 'node:crypto'
import { DURATION_PRESETS, VIDEO_LENGTHS, channelLimit, clampDurationId, entitlementsFor, isShortLength, secondsFromDurationId } from './entitlements.js'
import { VISUAL_STYLES, VISUAL_MODES, DEFAULT_STYLE, resolveStyleId, styleSample, usesFootage, visualStyleById } from './visual-styles.js'
import { estimateVideoCredits } from './studio-credits.js'
import { pickDefaultVoiceId } from './studio-voice.js'
import { offeredVoices, withNewVoices } from './voice-switch.js'
import { researchNicheFor } from './daily-ideas.js'
import { NICHES } from './niches.js'
import { resolveAccess } from './enforce.js'
import { FACELESS_CAPTION_SHADOW_CSS } from './faceless-preview.js'
import { kvGetJson, kvSetJsonTtl } from './kv.js'
import { loadStoredChannels, mcpFromStored, saveStoredChannels, storedFromMcp } from './channel-store.js'
import { runGatedApi } from './gate-run.js'
import { accountSnapshot } from './vidso-mcp.js'
import { cancelRunFor, changeHeldRun, lookAtRunFor, ownedRun, serverRunsOn, startRunFor } from './runs-api.js'
import { fallbackConcept, runThumbnailDirector, styleThumb, thumbRecipeKey, thumbnailImagePrompt } from './thumbnail-agent.js'
import { runPublishAgent } from './publish-agent.js'
import { publicRun } from './video-run.js'
import { buildChapters, chaptersText } from './channel-kit.js'
import { VIDEO_CARD_OUTPUT_SCHEMA, videoCardToolMeta } from './tubeops-mcp-widget.js'
import { YT_PRIVACY, issueYoutubeConnectTicket, loadYoutubeRecord, publicYoutubeStatus, uploadYoutubeFromArgs, youtubeConfigured, youtubeConnectStartUrl } from './youtube.js'

const MAX_VIDEOS_KEPT = 30
const ownerOf = (user) => String(user?.id || user?.user_id || user?.email || '').trim()

/** Tools a signed-in account without a paid plan may call: none. The connector is for paid plans only (4 Dec 2026). */
export const TUBEOPS_OPEN_TOOLS = new Set()

/** What Claude or ChatGPT is told when an account without a paid plan uses the connector. */
export const TUBEOPS_PLAN_NEEDED = 'Using TubeOps from Claude, ChatGPT or other AI apps needs a paid TubeOps plan. Pick one at https://www.tubeops.pro/create, then try again.'

/** Caption looks, as in the app's caption picker (dashboard FV_CAPTION_LOOKS). */
export const CAPTION_LOOKS = {
  bold: { name: 'Bold yellow', font: 'Montserrat', size: 66, color: '#ffffff', hl: '#ffd400', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 4 },
  clean: { name: 'Clean white', font: 'Montserrat', size: 58, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false },
  outline: { name: 'Heavy outline', font: 'Anton', size: 70, color: '#ffffff', hl: '#ff3b30', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 6 },
  doc: { name: 'Documentary', font: 'Montserrat', size: 54, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false },
  comic: { name: 'Comic pop', font: 'Bangers', size: 66, color: '#ffffff', hl: '#00e5ff', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 4 },
  mono: { name: 'Minimal', font: 'Montserrat', size: 50, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: false },
  hormozi: { name: 'Hormozi', font: 'Anton', size: 66, color: '#ffffff', hl: '#2bdc6c', shadow: true, stroke: true, strokeColor: '#000000', strokeW: 3, upper: true },
  beast: { name: 'MrBeast', font: 'Luckiest Guy', size: 68, color: '#ffd400', hl: '#3dff6e', shadow: false, stroke: true, strokeColor: '#000000', strokeW: 8, upper: true },
  karaoke: { name: 'Karaoke', font: 'Montserrat', size: 56, color: '#ffffff', hl: '#ffd400', shadow: true, stroke: true, strokeColor: '#000000', strokeW: 3 },
  cinematic: { name: 'Cinematic', font: 'Montserrat', size: 58, color: '#f5efe0', hl: '#e8c77a', shadow: true, stroke: false },
  minimal: { name: 'Modern minimal', font: 'Montserrat', size: 58, color: '#ffffff', hl: '#ff5a72', shadow: true, stroke: false },
  casefile: { name: 'Case file', font: 'Permanent Marker', size: 56, color: '#f2efe6', hl: '#ff4d4d', shadow: true, stroke: false },
  neon: { name: 'Neon', font: 'Anton', size: 66, color: '#ffffff', hl: '#29f0ff', shadow: true, stroke: true, strokeColor: '#6a00ff', strokeW: 4, upper: true },
  kids: { name: 'Kids bubbly', font: 'Baloo 2', size: 66, color: '#ffffff', hl: '#ffcf2e', shadow: false, stroke: true, strokeColor: '#5b2bd1', strokeW: 6 },
  explainer: { name: 'Explainer', font: 'Baloo 2', size: 100, color: '#ffffff', hl: '#ffffff', shadow: true, stroke: true, strokeColor: '#000000', strokeW: 3, y: 0.78, noPunct: true },
}
export const DEFAULT_CAPTIONS = 'bold'

/** Background music, as the app's music picker (dashboard FV_MUSIC). */
export const MUSIC = [
  { id: 'pulse', name: 'Pulse Drive', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' },
  { id: 'groove', name: 'Night Groove', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3' },
  { id: 'energy', name: 'High Energy', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3' },
  { id: 'chill', name: 'Chill Wave', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-8.mp3' },
  { id: 'cinematic', name: 'Cinematic Rise', url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-16.mp3' },
  { id: 'algorithms', name: 'Algorithms', url: 'https://files.freemusicarchive.org/storage-freemusicarchive-org/music/ccCommunity/Chad_Crouch/Arps/Chad_Crouch_-_Algorithms.mp3' },
]

function musicFrom(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw || raw === 'none' || raw === 'off' || raw === 'no music') return 'none'
  const hit = MUSIC.find((m) => m.id === raw || m.name.toLowerCase() === raw)
  if (!hit) fail(`Unknown music "${value}". Use one of: ${MUSIC.map((m) => m.id).join(', ')}, or none.`)
  return hit.id
}

/** The render settings for a caption look, shaped as the app sends them (dashboard fvServerRunSettings). */
export function captionSettings(id) {
  const L = CAPTION_LOOKS[id] || CAPTION_LOOKS[DEFAULT_CAPTIONS]
  return {
    font: L.font, size: L.size, color: L.color, highlight: L.hl, letterSpacing: 0, weight: 800, shadow: !!L.shadow,
    textShadow: L.shadow ? FACELESS_CAPTION_SHADOW_CSS : 'none',
    stroke: !!L.stroke, strokeColor: L.strokeColor || '#000000', strokeWidth: L.stroke ? L.strokeW : 0,
    outline: L.stroke ? (L.strokeColor || '#000000') : 'none', outlineWidth: L.stroke ? L.strokeW : 0,
    ...(L.y ? { y: L.y, noPunct: !!L.noPunct } : {}),
  }
}

function fail(message, status = 400) {
  const err = new Error(message)
  err.status = status
  throw err
}

function text(value) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] }
}

/** "3 min", "90s", "long_300", "10" (minutes) → a length the app offers. */
export function lengthFrom(value, fallback = 'long_600') {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return fallback
  const byId = VIDEO_LENGTHS.find((d) => d.id === raw)
  if (byId) return byId.id
  const byLabel = VIDEO_LENGTHS.find((d) => d.label.toLowerCase() === raw)
  if (byLabel) return byLabel.id
  const m = raw.match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?|m|min|mins|minutes?)?$/)
  if (!m) fail(`Unknown length "${value}". Pick one of: ${VIDEO_LENGTHS.map((d) => d.label).join(', ')}.`)
  const n = Number(m[1])
  const seconds = /^m/.test(m[2] || '') || (!m[2] && n <= 10) ? n * 60 : n
  // The nearest length on offer.
  const best = VIDEO_LENGTHS.reduce((a, b) => (Math.abs(b.seconds - seconds) < Math.abs(a.seconds - seconds) ? b : a))
  return clampDurationId(best.id)
}

export function styleFrom(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return DEFAULT_STYLE
  const lower = raw.toLowerCase()
  const hit = VISUAL_STYLES.find((s) => s.id === raw || s.name.toLowerCase() === lower)
  if (hit) return hit.id
  if (visualStyleById(raw)) return resolveStyleId(raw)
  fail(`Unknown style "${value}". Call video_options for the styles on offer.`)
}

function modeFrom(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return 'cheapest'
  const hit = VISUAL_MODES.find((m) => m.id === raw || m.name.toLowerCase() === raw || (raw === 'still' && m.id === 'cheapest') || (raw === 'animated' && m.id === 'cinematic'))
  if (!hit) fail(`Unknown picture mode "${value}". Use one of: ${VISUAL_MODES.map((m) => m.id).join(', ')}.`)
  return hit.id
}

function captionsFrom(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return DEFAULT_CAPTIONS
  if (raw === 'none' || raw === 'off') return 'none'
  const hit = Object.entries(CAPTION_LOOKS).find(([id, L]) => id === raw || L.name.toLowerCase() === raw)
  if (!hit) fail(`Unknown caption look "${value}". Use one of: ${Object.keys(CAPTION_LOOKS).join(', ')}, or none.`)
  return hit[0]
}

function nicheFrom(value) {
  const raw = String(value ?? '').trim()
  if (!raw) return ''
  const hit = NICHES.find((n) => n.id === raw.toLowerCase() || n.name.toLowerCase() === raw.toLowerCase())
  return hit ? hit.id : raw.slice(0, 80)
}

function lengthLabel(id) {
  return VIDEO_LENGTHS.find((d) => d.id === id)?.label || `${secondsFromDurationId(id) || 0}s`
}

// ---------------------------------------------------------------- channels (server copy)

export function normalizeChannel(c = {}, now = Date.now()) {
  const durationId = lengthFrom(c.durationId || c.length, 'long_600')
  const short = isShortLength(secondsFromDurationId(durationId))
  return {
    id: String(c.id || 'm' + randomBytes(5).toString('hex')),
    name: String(c.name || 'My channel').trim().slice(0, 40) || 'My channel',
    about: String(c.about || '').trim().slice(0, 300),
    niche: nicheFrom(c.niche),
    style: styleFrom(c.style),
    mode: modeFrom(c.mode),
    voiceId: String(c.voiceId || '').trim(),
    voiceName: String(c.voiceName || '').trim().slice(0, 60),
    durationId,
    aspect: c.aspect === '9:16' || c.aspect === '16:9' ? c.aspect : short ? '9:16' : '16:9',
    captions: captionsFrom(c.captions),
    music: musicFrom(c.music),
    musicVolume: Math.min(0.6, Math.max(0.05, Number(c.musicVolume) || 0.25)),
    characterUrl: /^https:\/\//.test(String(c.characterUrl || '')) ? String(c.characterUrl) : '',
    characterDesc: String(c.characterDesc || '').trim().slice(0, 300),
    videos: Array.isArray(c.videos) ? c.videos.slice(0, MAX_VIDEOS_KEPT) : [],
    created: Number(c.created) || now,
  }
}

/** A stored channel as the connector sees it; one the connector can't read (an old style or look) gets defaults. */
function channelFromStored(stored) {
  const m = mcpFromStored(stored)
  for (const drop of [[], ['style'], ['style', 'captions'], ['style', 'captions', 'mode', 'durationId', 'music']]) {
    try { return normalizeChannel({ ...m, ...Object.fromEntries(drop.map((f) => [f, ''])) }) } catch (_) {}
  }
  return null
}

/** The account's channels, shared with the app (lib/channel-store.js). */
async function loadChannels(owner) {
  return (await loadStoredChannels(owner)).map(channelFromStored).filter(Boolean)
}

/** Save the connector's whole list; app-only fields of each channel are kept. */
async function saveChannels(owner, list) {
  const stored = await loadStoredChannels(owner)
  const prev = new Map(stored.map((c) => [c.id, c]))
  await saveStoredChannels(owner, list.map((m) => storedFromMcp(m, prev.get(m.id))).filter(Boolean))
}

function findChannel(list, idOrName) {
  const want = String(idOrName || '').trim()
  if (!want) {
    if (list.length === 1) return list[0]
    fail(list.length ? 'Say which channel (channel_id from list_channels).' : 'There are no channels yet. Make one with create_channel.')
  }
  const hit = list.find((c) => c.id === want) || list.find((c) => c.name.toLowerCase() === want.toLowerCase())
  if (!hit) fail(`No channel "${want}". Call list_channels.`, 404)
  return hit
}

function publicChannel(c) {
  const style = VISUAL_STYLES.find((s) => s.id === c.style)
  return {
    channel_id: c.id,
    name: c.name,
    about: c.about,
    niche: c.niche,
    style: c.style,
    style_name: style?.name || c.style,
    pictures: VISUAL_MODES.find((m) => m.id === c.mode)?.note || '',
    picture_mode: c.mode,
    narrator_id: c.voiceId,
    narrator: c.voiceName,
    length: lengthLabel(c.durationId),
    aspect: c.aspect,
    captions: c.captions === 'none' ? 'none' : CAPTION_LOOKS[c.captions]?.name || c.captions,
    music: c.music === 'none' ? 'none' : MUSIC.find((m) => m.id === c.music)?.name || c.music,
    character: c.characterUrl ? { picture: c.characterUrl, description: c.characterDesc } : 'none',
    videos: c.videos.length,
  }
}

// ---------------------------------------------------------------- narrators

async function voiceList(ctx) {
  const out = await runGatedApi({ token: ctx.token, user: ctx.user, method: 'GET', subpath: 'tts/voices' })
  if (!out || out.status >= 400) fail(out?.body?.error || out?.body?.message || 'Could not load the narrators right now.', 502)
  const data = withNewVoices(out.body)
  const all = Array.isArray(data) ? data : Array.isArray(data?.voices) ? data.voices : []
  return { all, offered: offeredVoices(all) }
}

function publicVoice(v) {
  const labels = v?.labels && typeof v.labels === 'object' ? v.labels : {}
  return {
    narrator_id: String(v?.id || v?.voice_id || ''),
    name: String(v?.name || v?.label || ''),
    about: String(v?.desc || v?.description || [labels.gender, labels.accent, labels.age, labels.description || labels.use_case].filter(Boolean).join(', ')).slice(0, 140),
    sample: v?.preview_url || v?.preview || '',
  }
}

/** The narrator asked for (id or name), or the app's default one. */
async function resolveVoice(ctx, wanted) {
  const { all, offered } = await voiceList(ctx)
  const want = String(wanted || '').trim()
  if (want) {
    const lower = want.toLowerCase()
    const hit = offered.find((v) => String(v.id || v.voice_id) === want) || offered.find((v) => String(v.name || '').toLowerCase() === lower)
      || offered.find((v) => String(v.name || '').toLowerCase().startsWith(lower))
    if (!hit) fail(`Unknown narrator "${wanted}". Call list_narrators.`)
    return { id: String(hit.id || hit.voice_id), name: String(hit.name || '') }
  }
  const id = pickDefaultVoiceId(all, '')
  if (!id) fail('No narrators are available right now.', 502)
  const v = all.find((x) => String(x.id || x.voice_id) === id)
  return { id, name: String(v?.name || '') }
}

// ---------------------------------------------------------------- account

export async function accountView(user) {
  const a = await accountSnapshot(user)
  return {
    plan: a.plan || 'none',
    plan_active: !!a.plan_ok,
    credits_left: Number(a.studio_credits_remaining) || 0,
    credits_per_month: Number(a.studio_credits_limit) || 0,
    ...(a.plan_ok ? {} : { note: 'Making videos needs a TubeOps plan: https://www.tubeops.pro/#pricing' }),
  }
}

// ---------------------------------------------------------------- videos

function tierOf(user) {
  try { return resolveAccess(user)?.tier || '' } catch (_) { return '' }
}

export function estimateFor(channel, durationId, tier = '') {
  const seconds = secondsFromDurationId(durationId) || 600
  const est = estimateVideoCredits({ seconds, mode: channel.mode, style: channel.style, tier, character: !!channel.characterUrl })
  return { credits: est.total, seconds, scenes: est.scenes, animated_scenes: est.animated || 0, ...(est.footage ? { note: 'Documentary: real footage is free, so it may cost less than this.' } : {}) }
}

/** The run settings the app sends for a channel (dashboard fvServerRunSettings), from a server channel. */
export function runSettings(channel, { topic, durationId, aspect }) {
  const id = durationId || channel.durationId
  const seconds = secondsFromDurationId(id) || 600
  const short = isShortLength(seconds)
  const caption = channel.captions === 'none' ? null : CAPTION_LOOKS[channel.captions] || CAPTION_LOOKS[DEFAULT_CAPTIONS]
  return {
    topic: String(topic || '').trim().slice(0, 500),
    channel: channel.id,
    durationId: id,
    durationSeconds: seconds,
    // A Short is always tall and a long video wide, whatever the channel says, unless this video asks otherwise.
    aspect: aspectFrom(aspect) || (short ? '9:16' : '16:9'),
    angle: 'auto',
    voiceId: channel.voiceId,
    voiceSettings: {},
    visual: { style: channel.style, mode: channel.mode, pace: 'normal', characterUrl: channel.characterUrl || '', characterDesc: channel.characterUrl ? channel.characterDesc || '' : '' },
    caption: caption ? captionSettings(channel.captions) : null,
    captions: channel.captions !== 'none',
    captionUpper: !!caption?.upper,
    music: channel.music && channel.music !== 'none' ? { url: MUSIC.find((m) => m.id === channel.music)?.url, volume: channel.musicVolume || 0.25 } : null,
  }
}

/** "9:16", "vertical", "portrait", "tall" → 9:16; "16:9", "landscape", "wide", "horizontal" → 16:9; else ''. */
export function aspectFrom(value) {
  const v = String(value || '').trim().toLowerCase()
  if (!v) return ''
  if (/^9\s*[:x/]\s*16$|vertical|portrait|tall|short/.test(v)) return '9:16'
  if (/^16\s*[:x/]\s*9$|landscape|horizontal|wide/.test(v)) return '16:9'
  fail('aspect must be 9:16 (vertical, for Shorts) or 16:9 (landscape).')
}

const STAGE_WORDS = {
  script: 'Writing the script', title: 'Picking the title', retention: 'Checking the script', scenes_plan: 'Planning the scenes', scenes_draw: 'Drawing the scenes', footage: 'Finding real footage', film_plan: 'Planning the shots', film_refs: 'Drawing the characters', compose: 'Editing the video', save: 'Saving the video', media: 'Recording the narration', voice: 'Recording the narration',
  scenes: 'Drawing the scenes', animate: 'Animating scenes', render: 'Editing the video', done: 'Finished', cancelled: 'Cancelled', error: 'Stopped',
}

/** A run as Claude should see it: short, with the finished video's link. */
export function publicVideo(run) {
  if (!run) return null
  const lastLine = Array.isArray(run.log) && run.log.length ? run.log[run.log.length - 1].text : ''
  const out = {
    video_id: run.id,
    status: run.status,
    step: run.hold ? 'Waiting for your check' : STAGE_WORDS[run.stage] || run.stage,
    latest: lastLine,
    topic: run.topic,
    channel_id: run.channel,
    length: lengthLabel(run.durationId),
    aspect: run.aspect,
  }
  if (run.script?.title) out.title = run.script.title
  if (run.script?.options?.length) out.other_titles = run.script.options.slice(0, 4)
  if (run.scenes) out.scenes = `${run.scenes.drawn} of ${run.scenes.total} drawn`
  if (run.stage === 'render' && run.status === 'running') out.editing_progress = `${Math.round(Number(run.renderProgress) || 0)}%`
  if (run.videoUrl) out.video_url = run.videoUrl
  if (run.status === 'error') out.error = run.error || 'The video stopped.'
  if (run.waiting) out.note = 'Waiting for a fresh sign-in; checking again with video_status carries it on.'
  if (run.status === 'done' && run.script?.sections?.length) out.chapters = run.script.sections.map((s) => s.heading).filter(Boolean)
  if (run.credits) out.footage_credits = run.credits
  if (run.hold === 'script' && run.script) {
    out.waiting_for = 'script check'
    out.script = run.script.sections.map((x, i) => ({ n: i + 1, heading: x.heading, text: x.text }))
    out.words = run.script.words
    out.next = 'Show the user the script. Change it with edit_script, then continue_video. Nothing is narrated until then.'
  }
  if (run.hold === 'scenes' && run.sceneList) {
    out.waiting_for = 'scenes check'
    out.scenes_to_check = run.sceneList
    out.next = 'Show the user the scene list (what each picture will show). Change any with edit_scene, then continue_video. Nothing is drawn until then.'
  }
  return out
}

/** Roughly how far along a run is, for the card's bar. */
const STAGE_SHARE = { script: 5, title: 10, retention: 12, media: 18, voice: 18, expand: 22, film_plan: 24, scenes_plan: 26, film_refs: 30, footage: 35, scenes_draw: 35, animate: 70, compose: 78, render: 82, save: 97, done: 100 }

function progressOf(run) {
  if (run.status === 'done') return 100
  let p = STAGE_SHARE[run.stage] || 5
  const sc = run.scenes
  if (run.stage === 'scenes_draw' && sc?.total) p = 35 + Math.round(35 * (sc.drawn || 0) / sc.total)
  if (run.stage === 'render') p = 82 + Math.round(15 * Math.min(100, Number(run.renderProgress) || 0) / 100)
  return p
}

/**
 * What the in-chat video card shows (structuredContent of start_video, video_status, continue_video and
 * make_thumbnail; see lib/tubeops-mcp-widget.js): progress while it is made, then the player and thumbnail.
 */
export function videoCard(run, meta = {}, view = publicVideo(run)) {
  if (!run) return null
  const card = {
    kind: 'tubeops-video',
    video_id: run.id,
    status: run.status,
    step: view.step || '',
    progress: progressOf(run),
    title: run.script?.title || '',
    aspect: run.aspect || '16:9',
    length: view.length || '',
    thumbnailAspect: run.aspect === '9:16' ? '9:16' : '16:9',
  }
  if (run.scenes?.total && run.stage === 'scenes_draw') card.detail = `${run.scenes.drawn} of ${run.scenes.total} scenes drawn`
  if (run.videoUrl) card.videoUrl = run.videoUrl
  if (run.status === 'error') card.error = view.error || 'The video stopped.'
  if (view.waiting_for) card.waiting_for = view.waiting_for
  if (meta.thumb?.url) card.thumbnailUrl = meta.thumb.url
  else if (meta.thumb?.job) card.thumbnail = 'drawing'
  if (meta.youtube?.url) card.youtubeUrl = meta.youtube.url
  return card
}

/** A tool answer with the card: Claude reads the text, the card reads structuredContent. */
function withCard(value, card) {
  const out = text(value)
  if (card) out.structuredContent = card
  return out
}

// ---------------------------------------------------------------- thumbnails, descriptions, YouTube

const metaKey = (id) => 'mcp-video:' + id
const META_TTL = 60 * 24 * 3600
async function loadMeta(id) { return (await kvGetJson(metaKey(id))) || {} }
async function saveMeta(id, meta) { await kvSetJsonTtl(metaKey(id), meta, META_TTL) }

/** A call to this site's own API as the signed-in user (the same routes the app calls, charged the same way). */
async function selfCall(ctx, method, path, body, timeoutMs = 60000) {
  const res = await fetch(String(ctx.origin || '') + path, {
    method,
    headers: { Authorization: 'Bearer ' + ctx.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) fail(data.message || data.error || `Request failed (${res.status})`, res.status)
  return data
}

function scriptText(script) {
  return String(script?.full_script || (script?.sections || []).map((x) => x.text).join('\n\n'))
}

function openingOf(script) {
  return scriptText(script).split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 400)
}

const THUMB_MODEL = 'gpt-image-2' // as the app (dashboard THUMB_MODEL)

/** The thumbnail brief and picture request for a run, the way the app builds it (dashboard fvThumbAgent). */
export async function thumbnailRequest(run, { note = '', falKey, director = runThumbnailDirector } = {}) {
  const title = run.script?.title || run.settings?.topic || ''
  const topic = run.settings?.topic || ''
  const look = run.settings?.visual?.style || ''
  const art = visualStyleById(look)
  const artStyle = art ? art.name + ': ' + String(art.prompt || '').slice(0, 180) : ''
  const aspect = run.settings?.aspect === '9:16' ? '9:16' : '16:9'
  const recipeKey = thumbRecipeKey({ topic, title, group: '' })
  let concept = null
  try { concept = (await director({ title, topic, hook: openingOf(run.script), artStyle, recipeKey, note, count: 1, look, aspect, falKey }))?.concept || null } catch (_) {}
  if (!concept) concept = fallbackConcept({ title, recipeKey })
  const scenes = Array.isArray(run.scenes) ? run.scenes : []
  const web = (u) => /^https?:/.test(String(u || ''))
  // A documentary's thumbnail is built from its own real archive pictures; anything else from a drawn scene.
  const real = styleThumb(look)?.photo ? scenes.filter((x) => x.credit && web(x.image)).map((x) => x.image).slice(0, 3) : []
  const scene = scenes.find((x) => web(x.image))?.image || ''
  const image_urls = [run.settings?.visual?.characterUrl, ...(real.length ? real : [scene])].filter(web).slice(0, 4)
  const prompt = thumbnailImagePrompt({ concept, title, artStyle, hasRefs: image_urls.length > 0, look, aspect }) + (note ? ' The creator asked for: ' + note : '')
  return { concept, body: { prompt, model: THUMB_MODEL, aspect_ratio: aspect, quality: '2K', resolution: '2K', num_images: 1, ...(image_urls.length ? { image_urls } : {}) } }
}

/** Finish a thumbnail that is drawing: { url } when done, null while drawing. Saves it to the user's files. */
async function collectThumbnail(ctx, id, meta) {
  const t = meta.thumb
  if (!t?.job || t.url) return t?.url ? t : null
  let st
  try { st = await selfCall(ctx, 'POST', '/api/generate/image-status', t.job, 28000) } catch (e) {
    if (e.status === 422 || Date.now() - (t.at || 0) > 10 * 60 * 1000) { meta.thumb = { error: 'The thumbnail could not be drawn. Try make_thumbnail again.' }; await saveMeta(id, meta); return meta.thumb }
    return null
  }
  if (!st?.done || !st.urls?.[0]) return null
  let url = st.urls[0]
  try {
    const pack = await selfCall(ctx, 'POST', '/api/generate/image-save', { url, prompt: t.prompt || '', model: THUMB_MODEL, aspect_ratio: t.aspect || '16:9', quality: '2K', reference_images: t.refs || [] }, 60000)
    url = pack.items?.[0]?.storage_url || url
  } catch (_) {}
  meta.thumb = { url, text: t.text || '', at: Date.now() }
  await saveMeta(id, meta)
  return meta.thumb
}

async function waitForThumbnail(ctx, id, meta, ms = 70000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    const t = await collectThumbnail(ctx, id, meta)
    if (t) return t
    await new Promise((r) => setTimeout(r, 4000))
  }
  return null
}

/** Description, tags and chapters for a run (dashboard fvPublishAgent + chapters from the script). */
export async function describeRun(run, { falKey, niche = '', agent = runPublishAgent } = {}) {
  const out = await agent({ title: run.script?.title || '', topic: run.settings?.topic || '', script: scriptText(run.script).slice(0, 6000), niche, falKey })
  if (!out?.description) fail('No description came back. Try again.', 502)
  const seconds = Number(run.media?.duration) || Number(run.settings?.durationSeconds) || 0
  const chapters = buildChapters(run.script?.sections || [], seconds)
  const chapterBlock = chapters.length ? chaptersText(chapters) : ''
  const credits = run.scenes && usesFootage(run.settings?.visual?.style) ? footageLine(run.scenes) : ''
  const description = [out.description.trim(), chapterBlock, credits].filter(Boolean).join('\n\n').slice(0, 4900)
  return { description, tags: Array.isArray(out.tags) ? out.tags.slice(0, 20) : [], chapters }
}

function footageLine(scenes) {
  const names = [...new Set(scenes.map((x) => String(x.credit || '').trim()).filter(Boolean))].slice(0, 12)
  return names.length ? 'Footage: ' + names.join('; ') : ''
}

const wordsIn = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length

/** Apply an edit_script change to a held run's script (throws on bad input). */
export function editScript(run, a) {
  if (run.hold !== 'script') fail('This video is not waiting for its script check.', 409)
  const s = { ...run.script, sections: (run.script.sections || []).map((x) => ({ ...x })) }
  if (Array.isArray(a.sections) && a.sections.length) {
    s.sections = a.sections.map((x, i) => ({ heading: String(x.heading || s.sections[i]?.heading || 'Part ' + (i + 1)).slice(0, 120), text: String(x.text || '').trim() })).filter((x) => x.text)
    if (!s.sections.length) fail('The script is empty.')
  } else if (a.section_number != null) {
    const i = Number(a.section_number) - 1
    if (!s.sections[i]) fail(`There is no section ${a.section_number}. The script has ${s.sections.length}.`)
    if (a.text != null) { if (!String(a.text).trim()) fail('The new text is empty.'); s.sections[i].text = String(a.text).trim() }
    if (a.heading != null) s.sections[i].heading = String(a.heading).slice(0, 120)
  } else if (a.title == null) fail('Say what to change: section_number and text, sections, or title.')
  if (a.title != null && String(a.title).trim()) s.title = String(a.title).trim().slice(0, 100)
  s.full_script = s.sections.map((x) => x.text).join('\n\n')
  const words = wordsIn(s.full_script)
  const seconds = secondsFromDurationId(run.settings?.durationId) || Number(run.settings?.durationSeconds) || 0
  // Narration runs about 2.6 words a second; far off and the video comes out a different length.
  if (seconds && words > seconds * 4) fail(`That is ${words} words, too long for a ${Math.round(seconds)}-second video. Keep it under about ${Math.round(seconds * 2.9)}.`)
  run.script = s
}

/** Apply an edit_scene change to a held run's scene list. */
export function editScene(run, a) {
  if (run.hold !== 'scenes') fail('This video is not waiting for its scenes check.', 409)
  const i = Number(a.scene_number) - 1
  if (!run.scenes?.[i]) fail(`There is no scene ${a.scene_number}. The video has ${run.scenes?.length || 0}.`)
  const picture = String(a.picture || '').trim()
  if (picture.length < 5) fail('Describe what the picture should show.')
  run.scenes[i].prompt = picture.slice(0, 600)
}

/** A character reference picture in the channel's style (dashboard fvCreateCharacter). Waits for it. */
async function drawCharacter(ctx, channel, desc) {
  const style = visualStyleById(channel.style)
  const prompt = `Character reference sheet: one full-body view of ${desc}, standing, facing the viewer, plain light background, even lighting. ${style ? 'Style: ' + style.prompt + (style.who ? ', ' + style.who : '') + '.' : ''} No text.`
  const start = await selfCall(ctx, 'POST', '/api/generate/image', { prompt, model: 'nano-banana', aspect_ratio: '1:1', quality: '2K', resolution: '2K', num_images: 1 }, 150000)
  let url = start?.urls?.[0] || ''
  const until = Date.now() + 120000
  while (!url && start?.statusUrl && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 3000))
    try {
      const st = await selfCall(ctx, 'POST', '/api/generate/image-status', { statusUrl: start.statusUrl, responseUrl: start.responseUrl, handle: start.handle || '' }, 28000)
      if (st?.done && st.urls?.[0]) url = st.urls[0]
    } catch (e) { if (e.status === 422) fail('The character could not be drawn. Try again with a different description.', 502) }
  }
  if (!url) fail('The character is taking too long to draw. Try again in a minute.', 504)
  try { url = (await selfCall(ctx, 'POST', '/api/generate/image-save', { url, prompt, model: 'nano-banana', aspect_ratio: '1:1', quality: '2K' }, 60000)).items?.[0]?.storage_url || url } catch (_) {}
  return url
}

/** The card for a stored run (make_thumbnail): the video, if finished, with its thumbnail. */
function thumbCard(run, meta) {
  const view = publicRun(run)
  return { ...videoCard(view, meta, publicVideo(view)), only: 'thumbnail' }
}

async function finishedRun(user, id) {
  const run = await ownedRun(user, id).catch((e) => fail(e.status === 404 ? 'No video with that id.' : e.message, e.status || 500))
  if (!run.script?.title) fail('This video has no script yet. Wait until video_status shows its title.', 409)
  return run
}

// ---------------------------------------------------------------- tool list

export const TUBEOPS_MCP_INSTRUCTIONS = [
  'TubeOps makes faceless AI videos for YouTube (long videos and Shorts): a script, an AI narrator, an AI-drawn scene for every line, captions, edited into an MP4.',
  'Flow: list_channels (or create_channel: name, what it is about, style from video_options, narrator from list_narrators, length) → topic_ideas or the user\'s own topic → estimate_video and tell the user the credit cost → start_video → video_status every minute or so until status is done.',
  'A 10-minute video takes roughly 15 to 30 minutes. Videos are paid with the TubeOps plan\'s credits: always say the cost and get the user\'s OK before start_video.',
  'Shorts: when the user asks for a Short, a vertical video or 9:16, pass a Short length (15s to 90s) to start_video; Shorts always come out 9:16 even on a channel set to landscape. Pass aspect only if the user asks for something else.',
  'start_video puts one card in the chat that shows progress and then plays the finished video; make_thumbnail shows the thumbnail. Check video_status quietly to know when it is done, but do not paste video_url, thumbnail links or repeat the video: the user sees it once, in the card.',
  'Show style sample links and narrator sample links when the user is choosing.',
].join(' ')

export function tubeopsMcpTools() {
  const lengthProp = { type: 'string', description: `Video length: ${VIDEO_LENGTHS.map((d) => d.label).join(', ')}. Up to 90s is a vertical Short.` }
  const channelProp = { type: 'string', description: 'channel_id (or exact name) from list_channels. Optional when there is only one channel.' }
  const channelFields = {
    name: { type: 'string', description: 'Channel name, up to 40 characters.' },
    about: { type: 'string', description: 'What the channel is about, one or two sentences. Guides topic ideas.' },
    niche: { type: 'string', description: `Optional niche: ${NICHES.map((n) => n.id).join(', ')}, or free text.` },
    style: { type: 'string', description: 'Visual style id or name from video_options. Default Stickman cartoon.' },
    pictures: { type: 'string', enum: VISUAL_MODES.map((m) => m.id), description: 'cheapest = still pictures (default, cheapest), balanced = every third scene animated, cinematic = every scene animated (costs much more).' },
    narrator: { type: 'string', description: 'narrator_id or name from list_narrators. Default: TubeOps\'s default narrator.' },
    length: lengthProp,
    captions: { type: 'string', description: `Caption look: ${Object.keys(CAPTION_LOOKS).join(', ')}, or none. Default bold.` },
    music: { type: 'string', description: `Background music: ${MUSIC.map((m) => m.id).join(', ')}, or none (default).` },
    music_volume: { type: 'number', description: 'Music loudness under the narration, 0.05 to 0.6. Default 0.25.' },
  }
  const aspectProp = { type: 'string', enum: ['9:16', '16:9'], description: 'Optional. 9:16 = vertical (Shorts, TikTok, Reels), 16:9 = landscape. Default: 9:16 for Shorts, 16:9 for long videos. If the user says vertical, 9:16 or Short, pass 9:16.' }
  const none = { type: 'object', properties: {}, additionalProperties: false }
  const card = (invoking, invoked) => ({ outputSchema: VIDEO_CARD_OUTPUT_SCHEMA, _meta: videoCardToolMeta(invoking, invoked) })
  return [
    { name: 'tubeops_account', description: 'The TubeOps plan and how many credits are left.', inputSchema: none, annotations: { readOnlyHint: true } },
    { name: 'video_options', description: 'Visual styles (with sample pictures), picture modes, lengths and caption looks a channel can use.', inputSchema: none, annotations: { readOnlyHint: true } },
    { name: 'list_narrators', description: 'AI narrators with a sample to listen to.', inputSchema: none, annotations: { readOnlyHint: true } },
    { name: 'list_channels', description: 'The channels made through this connector, with their style, narrator and length.', inputSchema: none, annotations: { readOnlyHint: true } },
    {
      name: 'create_channel',
      description: 'Make a channel: its name, topic area, visual style, narrator, video length and captions. Every video started for it uses these.',
      inputSchema: { type: 'object', properties: channelFields, required: ['name', 'about'], additionalProperties: false },
    },
    {
      name: 'update_channel',
      description: 'Change a channel\'s name, about, style, pictures, narrator, length or captions.',
      inputSchema: { type: 'object', properties: { channel_id: channelProp, ...channelFields }, additionalProperties: false },
    },
    {
      name: 'delete_channel',
      description: 'Remove a channel from this connector. Videos already made are kept.',
      inputSchema: { type: 'object', properties: { channel_id: channelProp }, required: ['channel_id'], additionalProperties: false },
      annotations: { destructiveHint: true },
    },
    {
      name: 'topic_ideas',
      description: 'Video topic ideas for a channel, based on what is doing well on YouTube in its niche today.',
      inputSchema: { type: 'object', properties: { channel_id: channelProp }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'estimate_video',
      description: 'How many credits a video for this channel will cost, and how many the account has left.',
      inputSchema: { type: 'object', properties: { channel_id: channelProp, length: lengthProp, aspect: aspectProp }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'start_video',
      description: 'Start making a video for a channel on a topic. Uses credits: confirm the cost with the user first (estimate_video). A Short (length up to 90s) always comes out vertical 9:16 and a long video 16:9, whatever the channel is set to; pass aspect only to change that. The chat shows a card that follows the video and plays it when it is finished. Returns a video_id; then call video_status.',
      inputSchema: {
        type: 'object',
        properties: {
          channel_id: channelProp,
          topic: { type: 'string', description: 'The video\'s topic or working title, specific is better.' },
          length: { ...lengthProp, description: lengthProp.description + ' Default: the channel\'s length. When the user asks for a Short, pass its length here (e.g. 30s).' },
          aspect: aspectProp,
          check_script: { type: 'boolean', description: 'Pause after the script is written so the user can read and change it (edit_script, continue_video).' },
          check_scenes: { type: 'boolean', description: 'Pause after the scenes are planned so the user can change what each picture shows (edit_scene, continue_video).' },
        },
        required: ['topic'],
        additionalProperties: false,
      },
      ...card('Starting the video…', 'Video started'),
    },
    {
      name: 'video_status',
      description: 'Progress of a video being made, and video_url once it is finished. Without video_id: the latest video. The card start_video put in the chat already follows the video and plays it when finished: do not paste the link or describe it again unless asked.',
      inputSchema: { type: 'object', properties: { video_id: { type: 'string' } }, additionalProperties: false },
      annotations: { readOnlyHint: true },
      outputSchema: VIDEO_CARD_OUTPUT_SCHEMA,
    },
    {
      name: 'list_videos',
      description: 'Videos started through this connector, newest first, with their links when finished.',
      inputSchema: { type: 'object', properties: { channel_id: { type: 'string', description: 'Only this channel\'s videos.' } }, additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'cancel_video',
      description: 'Stop a video that is still being made. Credits already used for finished steps are not returned.',
      inputSchema: { type: 'object', properties: { video_id: { type: 'string' } }, required: ['video_id'], additionalProperties: false },
      annotations: { destructiveHint: true },
    },
    {
      name: 'set_character',
      description: 'Give a channel a recurring main character who appears the same in every scene. Either describe them (TubeOps draws a reference picture in the channel\'s style, a few credits) or pass a picture link. Pass remove to go back to no character. Every scene costs a little more with a character.',
      inputSchema: {
        type: 'object',
        properties: {
          channel_id: channelProp,
          description: { type: 'string', description: 'Who they are and how they look, e.g. "a young woman archaeologist with a red scarf and round glasses".' },
          picture_url: { type: 'string', description: 'Optional: an https link to a picture of the character to use instead of drawing one.' },
          remove: { type: 'boolean' },
        },
        additionalProperties: false,
      },
    },
    {
      name: 'edit_script',
      description: 'Change the script of a video that is waiting for its script check: one section by number, all sections at once, or the title.',
      inputSchema: {
        type: 'object',
        properties: {
          video_id: { type: 'string' },
          title: { type: 'string' },
          section_number: { type: 'integer', description: 'Which section to replace (from video_status), starting at 1.' },
          text: { type: 'string', description: 'The new narration for that section.' },
          heading: { type: 'string', description: 'Optional new heading for that section.' },
          sections: { type: 'array', description: 'Or the whole script, replacing every section.', items: { type: 'object', properties: { heading: { type: 'string' }, text: { type: 'string' } }, required: ['text'] } },
        },
        required: ['video_id'],
        additionalProperties: false,
      },
    },
    {
      name: 'edit_scene',
      description: 'Change what one scene\'s picture shows, for a video waiting for its scenes check. Describe what is in the picture, not the art style.',
      inputSchema: { type: 'object', properties: { video_id: { type: 'string' }, scene_number: { type: 'integer' }, picture: { type: 'string' } }, required: ['video_id', 'scene_number', 'picture'], additionalProperties: false },
    },
    {
      name: 'continue_video',
      description: 'The user is happy with the script (or scenes): carry on making the video.',
      inputSchema: { type: 'object', properties: { video_id: { type: 'string' } }, required: ['video_id'], additionalProperties: false },
    },
    {
      name: 'make_thumbnail',
      description: 'Design and draw a YouTube thumbnail for a finished (or nearly finished) video, in the video\'s own art style. Uses a few credits. Call again with a note to change it. Drawing takes about a minute: if it is still drawing, call video_status later.',
      inputSchema: { type: 'object', properties: { video_id: { type: 'string' }, note: { type: 'string', description: 'Optional: what the user wants on it, or what to change.' } }, required: ['video_id'], additionalProperties: false },
      ...card('Drawing the thumbnail…', 'Thumbnail'),
    },
    {
      name: 'write_description',
      description: 'Write the YouTube description, tags and chapters for a video from its script.',
      inputSchema: { type: 'object', properties: { video_id: { type: 'string' } }, required: ['video_id'], additionalProperties: false },
    },
    {
      name: 'youtube_status',
      description: 'Whether a YouTube channel is connected to this TubeOps account.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'youtube_connect_link',
      description: 'A one-time link the user opens in their browser to connect their YouTube channel to TubeOps (expires in 15 minutes).',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'upload_to_youtube',
      description: 'Upload a finished video to the connected YouTube channel, with its title, description and tags. Ask the user first, and which privacy they want (default private). The thumbnail is added in YouTube Studio from the links this returns.',
      inputSchema: {
        type: 'object',
        properties: {
          video_id: { type: 'string' },
          title: { type: 'string', description: 'Default: the video\'s title.' },
          description: { type: 'string', description: 'Default: the one from write_description (written now if missing).' },
          privacy: { type: 'string', enum: YT_PRIVACY, description: 'Default private.' },
        },
        required: ['video_id'],
        additionalProperties: false,
      },
      annotations: { destructiveHint: false, openWorldHint: true },
    },
  ]
}

export const TUBEOPS_TOOL_NAMES = new Set(tubeopsMcpTools().map((t) => t.name))

// ---------------------------------------------------------------- running a tool

function channelPatch(a) {
  const p = {}
  if (a.name != null) p.name = a.name
  if (a.about != null) p.about = a.about
  if (a.niche != null) p.niche = a.niche
  if (a.style != null) p.style = a.style
  if (a.pictures != null) p.mode = a.pictures
  if (a.length != null) p.durationId = lengthFrom(a.length)
  if (a.captions != null) p.captions = a.captions
  if (a.music != null) p.music = a.music
  if (a.music_volume != null) p.musicVolume = a.music_volume
  return p
}

/**
 * ctx: { user, token, origin, ideas({ niche, about, channel, avoid }) → { status, body } }.
 * Throws an Error with .code -32601 for unknown tools.
 */
export async function runTubeopsMcpTool(name, args, ctx) {
  if (!TUBEOPS_TOOL_NAMES.has(name)) throw Object.assign(new Error('Unknown tool'), { code: -32601 })
  const a = args && typeof args === 'object' ? args : {}
  const user = ctx?.user
  const owner = ownerOf(user)
  if (!owner) fail('Sign in to TubeOps first.', 401)

  if (name === 'tubeops_account') return text(await accountView(user))

  if (name === 'video_options') {
    return text({
      styles: VISUAL_STYLES.map((s) => ({ id: s.id, name: s.name, group: s.group, sample: styleSample(s.id), ...(usesFootage(s.id) ? { note: 'Documentary from real archive footage; long videos 3 min and up, or Shorts.' } : {}) })),
      pictures: VISUAL_MODES.map((m) => ({ id: m.id, name: m.name, what: m.note })),
      lengths: [...DURATION_PRESETS.shorts, ...DURATION_PRESETS.long].map((d) => d.label),
      captions: Object.entries(CAPTION_LOOKS).map(([id, L]) => ({ id, name: L.name })).concat([{ id: 'none', name: 'No captions' }]),
      music: MUSIC.map((m) => ({ id: m.id, name: m.name, listen: m.url })).concat([{ id: 'none', name: 'No music' }]),
      niches: NICHES.map((n) => ({ id: n.id, name: n.name })),
    })
  }

  if (name === 'list_narrators') {
    const { offered } = await voiceList(ctx)
    return text({ narrators: offered.map(publicVoice).filter((v) => v.narrator_id).slice(0, 60) })
  }

  const list = await loadChannels(owner)

  if (name === 'list_channels') {
    return text(list.length ? { channels: list.map(publicChannel) } : { channels: [], next: 'Make one with create_channel.' })
  }

  if (name === 'create_channel') {
    const limit = channelLimit(tierOf(user), user?.addon_channels)
    if (list.length >= limit) fail(`This plan allows ${limit} channel${limit === 1 ? '' : 's'}. Change an existing one with update_channel, or delete one.`, 403)
    if (!String(a.name || '').trim()) fail('Give the channel a name.')
    const voice = await resolveVoice(ctx, a.narrator)
    const channel = normalizeChannel({ ...channelPatch(a), voiceId: voice.id, voiceName: voice.name })
    await saveChannels(owner, [channel, ...list])
    return text({ channel: publicChannel(channel), next: 'Get topics with topic_ideas, or start_video with the user\'s topic.' })
  }

  if (name === 'update_channel') {
    const cur = findChannel(list, a.channel_id)
    const patch = channelPatch(a)
    if (a.narrator != null) { const v = await resolveVoice(ctx, a.narrator); patch.voiceId = v.id; patch.voiceName = v.name }
    if (patch.durationId && !a.aspect) patch.aspect = isShortLength(secondsFromDurationId(patch.durationId)) ? '9:16' : '16:9'
    const next = normalizeChannel({ ...cur, ...patch })
    await saveChannels(owner, list.map((c) => (c.id === cur.id ? next : c)))
    return text({ channel: publicChannel(next) })
  }

  if (name === 'delete_channel') {
    const cur = findChannel(list, a.channel_id)
    await saveChannels(owner, list.filter((c) => c.id !== cur.id))
    return text({ deleted: cur.name })
  }

  if (name === 'topic_ideas') {
    const ch = findChannel(list, a.channel_id)
    const niche = researchNicheFor({ niche: ch.niche, name: ch.name, about: ch.about })
    if (!niche || typeof ctx.ideas !== 'function') {
      return text({ ideas: [], note: 'No trend data for this channel\'s niche: suggest topics yourself from what the channel is about.' })
    }
    const avoid = ch.videos.map((v) => v.topic).filter(Boolean).slice(0, 20)
    const out = await ctx.ideas({ niche, about: ch.about, channel: ch.name, avoid })
    if (!out || out.status >= 400) return text({ ideas: [], note: 'Ideas are not available right now: suggest topics yourself from what the channel is about.' })
    const ideas = (out.body?.ideas || []).map((x) => (typeof x === 'string' ? { topic: x } : { topic: x.topic || '', why: x.why || '', ...(x.from?.title ? { based_on: { title: x.from.title, channel: x.from.channel || '', url: x.from.url || '' } } : {}) }))
    return text({ niche, ideas })
  }

  if (name === 'estimate_video') {
    const ch = findChannel(list, a.channel_id)
    const durationId = a.length ? lengthFrom(a.length) : ch.durationId
    const est = estimateFor(ch, durationId, tierOf(user))
    const acct = await accountView(user).catch(() => null)
    const left = acct?.credits_left
    const aspect = aspectFrom(a.aspect) || (isShortLength(secondsFromDurationId(durationId)) ? '9:16' : '16:9')
    return text({ length: lengthLabel(durationId), aspect, ...est, credits_left: left ?? null, ...(left != null && left < est.credits ? { warning: 'Not enough credits left for this video.' } : {}) })
  }

  if (name === 'start_video') {
    if (!serverRunsOn()) fail('Making videos from Claude is not switched on for this TubeOps site yet.', 501)
    const ch = findChannel(list, a.channel_id)
    const topic = String(a.topic || '').trim()
    if (topic.length < 3) fail('Give the video a topic.')
    const durationId = a.length ? lengthFrom(a.length) : ch.durationId
    const max = entitlementsFor(tierOf(user) || 'plus')?.max_video_length_seconds
    if (max && (secondsFromDurationId(durationId) || 0) > max) fail(`This plan makes videos up to ${Math.round(max / 60)} minutes.`, 403)
    if (!ch.voiceId) { const v = await resolveVoice(ctx, ''); ch.voiceId = v.id; ch.voiceName = v.name }
    const review = [a.check_script && 'script', a.check_scenes && 'scenes'].filter(Boolean)
    const out = await startRunFor({ user, token: ctx.token, settings: { ...runSettings(ch, { topic, durationId, aspect: a.aspect }), review }, origin: ctx.origin })
    if (out.status === 409) fail('This channel is still making its last video. Check it with video_status, or wait for it to finish.', 409)
    if (out.status >= 400) fail(out.body?.error || 'Could not start the video.', out.status)
    const run = out.body.run
    const est = estimateFor(ch, durationId, tierOf(user))
    ch.videos = [{ id: run.id, topic, at: Date.now() }, ...ch.videos].slice(0, MAX_VIDEOS_KEPT)
    await saveChannels(owner, list.map((c) => (c.id === ch.id ? normalizeChannel(ch) : c))).catch(() => {})
    return withCard({ video: publicVideo(run), estimated_credits: est.credits, next: review.length ? 'Call video_status in a minute: it will show the ' + review.join(' and then the ') + ' to check.' : 'Call video_status with this video_id every minute or two. A 10-minute video usually takes 15 to 30 minutes.' }, { ...videoCard(run), channel: ch.name })
  }

  if (name === 'video_status') {
    let id = String(a.video_id || '').trim()
    if (!id) {
      const newest = list.flatMap((c) => c.videos).sort((x, y) => (y.at || 0) - (x.at || 0))[0]
      if (!newest) fail('No videos yet. Start one with start_video.', 404)
      id = newest.id
    }
    const run = await lookAtRunFor({ user, token: ctx.token, id }).catch((e) => fail(e.status === 404 ? 'No video with that id.' : e.message, e.status || 500))
    const view = publicVideo(run)
    const meta = await loadMeta(run.id).catch(() => ({}))
    if (meta.thumb?.job && !meta.thumb.url) await collectThumbnail(ctx, run.id, meta).catch(() => null)
    if (meta.thumb?.url) view.thumbnail_url = meta.thumb.url
    else if (meta.thumb?.job) view.thumbnail = 'drawing'
    if (meta.publish?.description) view.description_ready = true
    if (meta.youtube?.url) view.youtube = meta.youtube
    if (run.status === 'running' && !view.next) view.next = 'Still being made. Check again in a minute or two.'
    if (run.status === 'done') view.next = view.youtube ? 'Uploaded. Share the YouTube link.' : 'Finished: it plays in the card in the chat, so do not paste video_url. Say it is ready in one line and offer make_thumbnail, write_description and upload_to_youtube.'
    const ch = list.find((c) => c.id === run.channel)
    return withCard(view, { ...videoCard(run, meta, view), ...(ch ? { channel: ch.name } : {}) })
  }

  if (name === 'list_videos') {
    const chans = a.channel_id ? [findChannel(list, a.channel_id)] : list
    const items = chans.flatMap((c) => c.videos.map((v) => ({ ...v, channel: c.name }))).sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 20)
    const videos = await Promise.all(items.map(async (v) => {
      const run = await ownedRun(user, v.id).catch(() => null)
      if (!run) return { video_id: v.id, topic: v.topic, channel: v.channel, status: 'expired' }
      return { video_id: v.id, channel: v.channel, topic: v.topic, status: run.status, title: run.script?.title || undefined, video_url: run.videoUrl || undefined, started: new Date(v.at).toISOString() }
    }))
    return text({ videos })
  }

  if (name === 'set_character') {
    const ch = findChannel(list, a.channel_id)
    let next
    if (a.remove) next = { ...ch, characterUrl: '', characterDesc: '' }
    else {
      const desc = String(a.description || '').trim().slice(0, 300)
      const given = String(a.picture_url || '').trim()
      if (given && !/^https:\/\//.test(given)) fail('The picture link must start with https://')
      if (!desc && !given) fail('Describe the character, or give a picture link.')
      const url = given || await drawCharacter(ctx, ch, desc)
      next = { ...ch, characterUrl: url, characterDesc: desc || 'the main character in the picture' }
    }
    const saved = normalizeChannel(next)
    await saveChannels(owner, list.map((c) => (c.id === ch.id ? saved : c)))
    return text({ channel: publicChannel(saved), ...(saved.characterUrl ? { next: 'Show the user the character picture. Every new video for this channel uses it.' } : {}) })
  }

  if (name === 'edit_script' || name === 'edit_scene' || name === 'continue_video') {
    const id = String(a.video_id || '')
    const change = name === 'edit_script' ? (run) => editScript(run, a) : name === 'edit_scene' ? (run) => editScene(run, a) : null
    const run = await changeHeldRun({ user, token: ctx.token, id, change, carryOn: name === 'continue_video' })
      .catch((e) => fail(e.status === 404 ? 'No video with that id.' : e.message, e.status || 500))
    const view = publicVideo(run)
    if (name === 'continue_video') {
      view.next = 'Carrying on. Call video_status every minute or two.'
      return text(view)
    }
    return text(view)
  }

  if (name === 'make_thumbnail') {
    const run = await finishedRun(user, a.video_id)
    if (!run.scenes?.some?.((x) => x.image)) fail('The scenes are not drawn yet. Make the thumbnail once video_status shows the scenes drawn.', 409)
    const meta = await loadMeta(run.id)
    if (meta.thumb?.job && !meta.thumb.url && Date.now() - (meta.thumb.at || 0) < 3 * 60 * 1000 && !a.note) {
      const t = await waitForThumbnail(ctx, run.id, meta)
      return withCard(t?.url ? { thumbnail_url: t.url, text_on_it: t.text, shown: 'The thumbnail shows in the chat.' } : { status: 'drawing', next: 'Still drawing. Call video_status in a minute.' }, thumbCard(run, meta))
    }
    const { concept, body } = await thumbnailRequest(run, { note: String(a.note || '').slice(0, 300), falKey: ctx.falKey })
    // Live answers at once with a job; the local preview waits for the picture itself.
    const start = await selfCall(ctx, 'POST', '/api/generate/image', body, 150000)
    meta.thumb = start?.urls?.[0]
      ? { job: null, url: '', at: Date.now() }
      : { job: { statusUrl: start.statusUrl, responseUrl: start.responseUrl, handle: start.handle || '' }, at: Date.now(), prompt: body.prompt, aspect: body.aspect_ratio, refs: body.image_urls || [], text: concept?.text || '' }
    if (start?.urls?.[0]) meta.thumb = { url: start.urls[0], text: concept?.text || '', at: Date.now() }
    await saveMeta(run.id, meta)
    const t = meta.thumb.url ? meta.thumb : await waitForThumbnail(ctx, run.id, meta)
    if (t?.error) fail(t.error, 502)
    return withCard(t?.url ? { thumbnail_url: t.url, text_on_it: t.text || concept?.text || '', idea: concept?.subject || '', shown: 'The thumbnail shows in the chat.' } : { status: 'drawing', idea: concept?.subject || '', next: 'Still drawing. Call video_status in a minute; it shows thumbnail_url when ready.' }, thumbCard(run, meta))
  }

  if (name === 'write_description') {
    const run = await finishedRun(user, a.video_id)
    const ch = list.find((c) => c.id === run.settings?.channel)
    const out = await describeRun(run, { falKey: ctx.falKey, niche: ch?.niche || '' })
    const meta = await loadMeta(run.id)
    meta.publish = { description: out.description, tags: out.tags, at: Date.now() }
    await saveMeta(run.id, meta)
    return text({ title: run.script.title, description: out.description, tags: out.tags })
  }

  if (name === 'youtube_status') {
    const rec = await loadYoutubeRecord(ctx.token).catch(() => null)
    const st = publicYoutubeStatus(rec, ctx.req, { configured: youtubeConfigured() })
    return text({ connected: !!st.connected, channel: st.channel?.title || '', needs_reconnect: !!st.needsReconnect, default_privacy: st.privacy, ...(st.connected ? {} : { next: 'Call youtube_connect_link and give the user the link.' }) })
  }

  if (name === 'youtube_connect_link') {
    if (!youtubeConfigured()) fail('YouTube uploads are not set up on this TubeOps site yet.', 501)
    const ticket = issueYoutubeConnectTicket({ token: ctx.token, returnTo: '/video-generation?youtube=connected' })
    return text({ link: youtubeConnectStartUrl(ctx.origin, ticket), note: 'Open it in a browser and pick the channel. It expires in 15 minutes. Then call youtube_status.' })
  }

  if (name === 'upload_to_youtube') {
    const run = await finishedRun(user, a.video_id)
    if (run.status !== 'done' || !run.videoUrl) fail('The video is not finished yet.', 409)
    const meta = await loadMeta(run.id)
    if (meta.youtube?.url && !a.again) return text({ already_uploaded: meta.youtube })
    let publish = meta.publish
    if (!a.description && !publish?.description) {
      const ch = list.find((c) => c.id === run.settings?.channel)
      publish = await describeRun(run, { falKey: ctx.falKey, niche: ch?.niche || '' }).catch(() => null)
      if (publish) { meta.publish = { ...publish, at: Date.now() }; await saveMeta(run.id, meta) }
    }
    const title = String(a.title || run.script.title || run.settings.topic).slice(0, 100)
    let out
    try {
      out = await uploadYoutubeFromArgs(ctx.token, { video_url: run.videoUrl, title, description: a.description || publish?.description || '', tags: publish?.tags || [], privacy: a.privacy || 'private' })
    } catch (e) {
      if (e?.code === 'reconnect' || e?.code === 'not_connected') fail(e.message + ' Call youtube_connect_link and give the user the link.', 409)
      throw e
    }
    // The thumbnail isn't sent from here: customer files never pass through the website's host (Railway would
    // have to do it). The user sets it in YouTube Studio from the link.
    const thumb = meta.thumb?.url ? meta.thumb : await collectThumbnail(ctx, run.id, meta).catch(() => null)
    const thumbnail = thumb?.url ? { picture: thumb.url, set_it_here: out?.studioUrl || '', note: 'Download the picture and add it under Thumbnail in YouTube Studio.' } : 'none made yet'
    meta.youtube = { id: out?.videoId || '', url: out?.url || '', studio: out?.studioUrl || '', privacy: out?.privacy || a.privacy || 'private', at: Date.now() }
    await saveMeta(run.id, meta)
    return text({ uploaded: meta.youtube, title, thumbnail })
  }

  if (name === 'cancel_video') {
    const run = await cancelRunFor({ user, id: String(a.video_id || '') }).catch((e) => fail(e.status === 404 ? 'No video with that id.' : e.message, e.status || 500))
    return text(publicVideo(run))
  }

  throw Object.assign(new Error('Unknown tool'), { code: -32601 })
}
