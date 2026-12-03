// Remembers work the server pays for once (a shot's check and redraw): in KV when it is set up, else in this process.
import { kvConfigured, kvGet, kvLock, kvReadJson, kvSetJsonTtl } from './kv.js'

export function onceStore(ns, ttlSeconds) {
  const all = globalThis.__vidsoOnce || (globalThis.__vidsoOnce = new Map())
  return {
    /** The saved value, null when there is none, or undefined when the store is down. */
    read: async (key) => (kvConfigured() ? kvReadJson(ns + key) : all.get(ns + key) ?? null),
    save: async (key, value) => (kvConfigured() ? kvSetJsonTtl(ns + key, value, ttlSeconds) : !!all.set(ns + key, value)),
    /** True only for the first caller. */
    claim: async (key, now) => {
      if (kvConfigured()) return kvLock(ns + key, ttlSeconds)
      if (all.has(ns + key)) return false
      all.set(ns + key, now)
      return true
    },
    claimedAt: async (key) => Number(kvConfigured() ? await kvGet(ns + key) : all.get(ns + key)) || 0,
    clear: () => { for (const k of [...all.keys()]) if (k.startsWith(ns)) all.delete(k) },
  }
}
