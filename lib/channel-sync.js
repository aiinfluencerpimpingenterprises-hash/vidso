/**
 * Keeping the app's channels (kept in the browser by lib/agents-chat.js) in step with the account's server copy
 * (lib/channel-store.js), which the MCP connector reads and writes too.
 *
 * The browser remembers which channel ids it last agreed on with the server (`synced`). That tells a channel
 * deleted here (still on the server, in `synced`) from one made elsewhere (on the server, not in `synced`), and a
 * channel deleted elsewhere (here, in `synced`, gone from the server) from one made here (not in `synced`).
 */

const sameChannel = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The browser's channels after reading the server's. Returns { list, changed, needsPush }.
 * The server's copy of a channel wins: every change here is sent up as soon as it is saved.
 */
export function localAfterPull(local = [], server = [], synced = null) {
  const known = synced ? new Set(synced) : null
  const serverById = new Map(server.map((c) => [c.id, c]))
  const out = []
  let changed = false
  let needsPush = false
  for (const c of local) {
    const s = serverById.get(c.id)
    if (s) {
      const merged = { ...c, ...s }
      if (!sameChannel(merged, c)) changed = true
      out.push(merged)
    } else if (known && known.has(c.id)) {
      changed = true // deleted elsewhere (from Claude, or another browser)
    } else {
      out.push(c)
      needsPush = true // made here, not sent yet
    }
  }
  const here = new Set(local.map((c) => c.id))
  for (const s of server) {
    if (here.has(s.id)) continue
    if (known && known.has(s.id)) { needsPush = true; continue } // deleted here, not sent yet
    out.push({ ...s })
    changed = true // made elsewhere
  }
  return { list: out, changed, needsPush }
}

/** What to send after a change here: every channel, and the ones deleted since the last sync. */
export function pushBody(local = [], synced = null) {
  const ids = new Set(local.map((c) => c.id))
  return { list: local, removed: (synced || []).filter((id) => !ids.has(id)) }
}
