import { currentVoiceId, offeredVoices } from './voice-switch.js'

export function pickDefaultVoiceId(voices, current) {
  const all = Array.isArray(voices) ? voices : []
  const cur = currentVoiceId(String(current || '').trim(), all)
  const list = offeredVoices(all)
  if (cur && list.some((v) => String(v?.id || '') === cur)) return cur
  return String(list[0]?.id || '')
}
