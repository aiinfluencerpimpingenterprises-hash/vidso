/**
 * ElevenLabs turns off its default voices on 31 December 2026. This is the move to the voices it suggests
 * instead ("Infinity" voices: made by ElevenLabs from licensed recordings, with no end date).
 * Table: https://elevenlabs.io/docs/help-center/product/voice-customization/my-voices/what-are-default-voices
 *
 * Library voices work by id without being saved to an account, so the replacements are added to the voice list
 * here (withNewVoices). Checked 30 Nov 2026: all 19 ids spoke through ElevenLabs on fal, and a made-up id was
 * refused. Still to check: that Railway narrates with an id it doesn't list itself. Until SWITCH_FROM, a channel
 * keeps its old voice while that voice is still listed. Set SWITCH_NOW to true to move every channel early, once
 * a real video has been narrated with a new voice.
 */
export const SWITCH_NOW = false
/** A few days before the voices stop, so nothing breaks over the holidays. */
export const SWITCH_FROM = Date.UTC(2026, 11, 28)
/** The day they stop. A voice we added ourselves, which Railway hasn't been seen to use, waits until then. */
export const VOICES_END = Date.UTC(2026, 11, 31)

/** [old name, old id, new name, new id] */
export const VOICE_SWITCH = [
  ['Roger', 'CwhRBWXzGAHq8TQ4Fs17', 'Darian - Warm Grounded Storyteller', 'gOupLcAkjEnguROwi4oS'],
  ['Sarah', 'EXAVITQu4vr4xnSDxMaL', 'Talia - Warm Soft Guide', 'OZ0L6eISlOejga3XjDFt'],
  ['Laura', 'FGY2WhTYpPnrIDTdsKH5', 'Elara - Crisp Pro Narrator', 'WQP7cQUF5aAS6Axh5yaa'],
  ['Charlie', 'IKne3meq5aSn9XLyUdCD', 'Baxter - Dry Calm Aussie', 'jSuBIjxMKhqIfb0wCK1F'],
  ['George', 'JBFqnCBsd6RMkjVDRZzb', 'Eldrin - Crisp British Baritone', '6WwXjDDEMyNmFG95zycZ'],
  ['Callum', 'N2lVS1w4EtoT3dr4eOWO', 'Callum - Husky Trickster', 'fs2OqxduwXgp9foh2xjK'],
  ['River', 'SAz9YHcvj6GT2YYXdXww', 'Elowen - Upbeat Modern Narrator', 'dvbL7qkNGZY1IqPGZAjM'],
  ['Harry', 'SOYHLrjzK2X1ezoPC6cr', 'Kaelen - Amateur Warrior', '10NkTYmU7tSz3Kkl3Lex'],
  ['Liam', 'TX3LPaxmHKxFdv7VOQHJ', 'Lawrence - Bright and Informative', 'ktkP7Nsj67dw2zcplQYt'],
  ['Alice', 'Xb7hH8MSUJpSbSDYk0k2', 'Alicia - Polished Global Anchor', 'BFd5oBc2DDna33pSi4Gf'],
  ['Matilda', 'XrExE9yKIg1WjnnlVkGX', 'Maisie - Friendly Casual Neighbor', 'QtY3JBOUKEB5xzrRfOKc'],
  ['Will', 'bIHbv24MWmeRgasZH58o', 'Warren - Effortless and Cool', '7QN34D2r3hCNwbOYIeK0'],
  ['Jessica', 'cgSgspJ2msm6clMCkdW9', 'Jade - Upbeat and Natural', 'g7LVvkPWALzPxOQbF6OE'],
  ['Eric', 'cjVigY5qzO86Huf0OWal', 'Eddie - Natural and Helpful', 'l7kNoIfnJKPg7779LI2t'],
  ['Chris', 'iP95p4xoKVk53GoZ742B', 'Caleb - Trusted Guide', 'AaOhDHYJ1XLZk74lXhdE'],
  ['Brian', 'nPczCjzI2devNBz1zQrb', 'Sawyer - Midnight Storyteller', '8dEUmyPMdDdK91vboYih'],
  ['Daniel', 'onwK4e9ZLuTAKqWW03F9', 'Finley - Articulate Anchor', 'fnYMz3F5gMEDGMWcH1ex'],
  ['Lily', 'pFZP5JQG7iQjIQuC4Bku', 'Florence - Atmospheric Storyteller', '22N9cF8z0o7y23njdyaY'],
  ['Bill', 'pqHfZKP75CvOlQylNhV4', 'Wyatt - Seasoned Mentor', 'FrS6cKLB1wg4WYgPa9GW'],
].map(([oldName, oldId, newName, newId]) => ({ oldName, oldId, newName, newId }))

/** The new voices as list entries, each with a short sample (home/voices, made with that voice). */
const NEW_VOICES = VOICE_SWITCH.map((x) => ({ id: x.newId, name: x.newName, category: 'library', added: true, preview_url: `/home/voices/${x.newId}.mp3` }))

const BY_OLD = new Map(VOICE_SWITCH.map((x) => [x.oldId, x]))
const idOf = (v) => String(v?.id || v?.voice_id || '')
const plain = (t) => String(t || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim()

/**
 * The listed voice that replaces an old one, or null. Matched by id, else by its full name (a library voice
 * saved to an account may get its own id). Never an old voice: the old Callum is also "Callum - Husky Trickster".
 */
export function replacementFor(oldId, voices) {
  const row = BY_OLD.get(String(oldId || ''))
  if (!row) return null
  const list = (Array.isArray(voices) ? voices : []).filter((v) => !BY_OLD.has(idOf(v)))
  return list.find((v) => idOf(v) === row.newId)
    || list.find((v) => String(v?.category || '').toLowerCase() !== 'premade' && plain(v?.name) === plain(row.newName)) || null
}

/**
 * Railway's voices plus the new ones it doesn't list. Its own entry wins, so nothing shows twice. Takes the
 * answer in either shape ([...] or { voices: [...] }) and gives back the same shape; anything else is left alone.
 * `origin` makes the samples full links, for use outside the site.
 */
export function withNewVoices(data, { origin = '' } = {}) {
  const list = Array.isArray(data) ? data : Array.isArray(data?.voices) ? data.voices : null
  if (!list) return data
  const extra = NEW_VOICES.filter((v, i) => !replacementFor(VOICE_SWITCH[i].oldId, list)).map((v) => ({ ...v, preview_url: origin + v.preview_url }))
  const all = [...list, ...extra]
  return Array.isArray(data) ? all : { ...data, voices: all }
}

/** The voice to use for a saved id: itself, or its replacement once it is time. */
export function currentVoiceId(id, voices, { now = Date.now(), force = SWITCH_NOW } = {}) {
  const key = String(id || '')
  if (!BY_OLD.has(key)) return key
  const list = Array.isArray(voices) ? voices : []
  const gone = !list.some((v) => idOf(v) === key)
  const next = replacementFor(key, list)
  if (!next) return key
  return force || gone || now >= (next.added ? VOICES_END : SWITCH_FROM) ? idOf(next) : key
}

/** The voices to offer: an old one is left out once its replacement has taken over. */
export function offeredVoices(voices, opts) {
  const list = Array.isArray(voices) ? voices : []
  return list.filter((v) => currentVoiceId(idOf(v), list, opts) === idOf(v))
}

/** A new voice counts as the one it replaces when a channel's best narrators are chosen: its old name, or ''. */
export function replacesName(v) {
  if (BY_OLD.has(idOf(v))) return ''
  const row = VOICE_SWITCH.find((x) => x.newId === idOf(v))
    || (String(v?.category || '').toLowerCase() !== 'premade' && v?.name ? VOICE_SWITCH.find((x) => plain(x.newName) === plain(`${v.name}`) || (v.desc && plain(x.newName) === plain(`${v.name} ${v.desc}`))) : null)
  return row ? row.oldName : ''
}

/** What to change on saved channels: [{ id, voiceId, voiceLabel }]. Empty until a replacement takes over. */
export function channelSwitches(channels, voices, opts) {
  const out = []
  for (const c of Array.isArray(channels) ? channels : []) {
    const next = currentVoiceId(c?.voiceId, voices, opts)
    if (!c?.voiceId || next === c.voiceId) continue
    out.push({ id: c.id, voiceId: next, voiceLabel: String((voices || []).find((v) => idOf(v) === next)?.name || '').split(' - ')[0] })
  }
  return out
}
