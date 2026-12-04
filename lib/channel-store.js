/**
 * One server copy of an account's channels, shared by the app (lib/agents-chat.js profiles, kept in the browser
 * and synced here) and the MCP connector (lib/tubeops-mcp.js). Stored in the app's channel shape
 * (lib/channel-kit.js normalizeProfile) plus what only the connector sets (music, its video list).
 *
 * KV `channels:<owner>` = { list, updated }. Channels the connector made before this existed
 * (`mcp-channels:<owner>`) are moved in on first read.
 */
import { kvGetJson, kvSetJsonTtl } from './kv.js'

const TTL = 400 * 24 * 3600
const MAX = 50
const key = (owner) => 'channels:' + owner
const oldKey = (owner) => 'mcp-channels:' + owner

/** The app's fields a channel keeps on the server (anything else the browser holds stays in the browser). */
const APP_FIELDS = ['id', 'name', 'about', 'genre', 'niche', 'visualStyle', 'visualMode', 'scenePace', 'voiceId', 'voiceLabel', 'captions', 'captionStyle', 'durationId', 'aspect', 'angle', 'characterUrl', 'characterDesc', 'avatarUrl']
/** Fields only the connector sets. */
const EXTRA_FIELDS = ['music', 'musicVolume', 'captionsOff', 'videos', 'created']

const clip = (v, n) => String(v ?? '').slice(0, n)

/** A channel as stored: the app's fields and the connector's, nothing else, bounded. */
export function cleanStored(c = {}) {
  const out = {}
  for (const f of APP_FIELDS) if (c[f] != null && typeof c[f] !== 'object') out[f] = clip(c[f], f === 'about' || f === 'characterDesc' ? 600 : 400)
  if (c.captionStyle && typeof c.captionStyle === 'object') out.captionStyle = c.captionStyle
  for (const f of EXTRA_FIELDS) if (c[f] != null) out[f] = c[f]
  if (Array.isArray(out.videos)) out.videos = out.videos.slice(0, 30)
  if (!out.id) return null
  return out
}

/** A connector channel (lib/tubeops-mcp.js shape) → stored, keeping the app-only fields it had. */
export function storedFromMcp(m, prev = {}) {
  return cleanStored({
    ...prev,
    id: m.id,
    name: m.name,
    about: m.about,
    niche: m.niche,
    visualStyle: m.style,
    visualMode: m.mode,
    voiceId: m.voiceId,
    voiceLabel: m.voiceName,
    durationId: m.durationId,
    aspect: m.aspect,
    // The app has no "no captions" look: the connector keeps that on its own.
    captions: m.captions === 'none' ? (prev.captions || '') : m.captions,
    captionsOff: m.captions === 'none',
    characterUrl: m.characterUrl,
    characterDesc: m.characterDesc,
    music: m.music,
    musicVolume: m.musicVolume,
    videos: m.videos,
    created: m.created,
  })
}

/** Stored → the connector's fields (lib/tubeops-mcp.js normalizeChannel finishes it). */
export function mcpFromStored(s) {
  return {
    id: s.id,
    name: s.name,
    about: s.about,
    niche: s.niche,
    style: s.visualStyle,
    mode: s.visualMode,
    voiceId: s.voiceId,
    voiceName: s.voiceLabel,
    durationId: s.durationId,
    aspect: s.aspect,
    captions: s.captionsOff ? 'none' : s.captions,
    characterUrl: s.characterUrl,
    characterDesc: s.characterDesc,
    music: s.music,
    musicVolume: s.musicVolume,
    videos: s.videos,
    created: s.created,
  }
}

/**
 * The app's channels after a sync: theirs replace the server's with the same id, new ones are added, and
 * the ones the app deleted since its last sync are dropped. The connector's own fields survive the app's save.
 */
export function mergeFromApp(server = [], { list = [], removed = [] } = {}) {
  const gone = new Set((Array.isArray(removed) ? removed : []).map(String))
  const byId = new Map(server.map((c) => [c.id, c]))
  const out = server.filter((c) => !gone.has(c.id))
  for (const raw of Array.isArray(list) ? list : []) {
    const prev = byId.get(raw?.id) || {}
    const extras = Object.fromEntries(EXTRA_FIELDS.filter((f) => prev[f] != null).map((f) => [f, prev[f]]))
    const c = cleanStored({ ...raw, ...extras })
    if (!c || gone.has(c.id)) continue
    const i = out.findIndex((x) => x.id === c.id)
    if (i >= 0) out[i] = c
    else out.push(c)
  }
  return out.slice(0, MAX)
}

export async function loadStoredChannels(owner) {
  const rec = await kvGetJson(key(owner))
  if (rec && Array.isArray(rec.list)) return rec.list
  // First read: bring over the connector's channels from before the shared copy.
  const old = await kvGetJson(oldKey(owner)).catch(() => null)
  const list = Array.isArray(old?.list) ? old.list.map((m) => storedFromMcp(m)).filter(Boolean) : []
  if (list.length) await saveStoredChannels(owner, list)
  return list
}

export async function saveStoredChannels(owner, list) {
  const ok = await kvSetJsonTtl(key(owner), { list: list.slice(0, MAX), updated: Date.now() }, TTL)
  if (!ok) {
    const err = new Error('Could not save the channels. Try again.')
    err.status = 503
    throw err
  }
  return list
}
