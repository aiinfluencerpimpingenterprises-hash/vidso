/**
 * The chat shows what each agent is doing. An agent reports progress many times
 * ("Drawing scene 8 of 65", "Drawing scene 16 of 65"…); shown one bubble each, a
 * video filled the chat with dozens of messages. Here a run of progress lines from
 * the same agent becomes one line, the latest, and it goes once that agent reports
 * it is done or stuck.
 */
export function collapseProgress(log = []) {
  const out = []
  for (const e of Array.isArray(log) ? log : []) {
    const last = out[out.length - 1]
    if (last && last.kind === 'working' && last.agent === e?.agent) {
      // Same agent, still on the same stretch of work: the newer line replaces the older one,
      // keeping the time the work started so the message does not jump around.
      out[out.length - 1] = e.kind === 'working' ? { ...e, at: last.at } : e
      continue
    }
    out.push(e)
  }
  return out
}
