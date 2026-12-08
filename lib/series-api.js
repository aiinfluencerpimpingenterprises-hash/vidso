/**
 * The app's side of daily series (lib/series.js), served by the /api/youtube function:
 *
 *   GET  /api/youtube/series                       { available, series: { [channel]: series }, episodes }
 *   POST /api/youtube/series { channel, series }   save one channel's series
 *
 * and what the every-minute job needs to make an episode (seriesDeps).
 */
import { send, readJson, requireUser } from '../api/_lib/http.js'
import { evaluatePlan, toHttp, resolveAccess } from './enforce.js'
import { kvGetJson } from './kv.js'
import { entitlementsFor, secondsFromDurationId } from './entitlements.js'
import { loadStoredChannels, mcpFromStored } from './channel-store.js'
import { accountView, estimateFor, normalizeChannel, runSettings } from './tubeops-mcp.js'
import { ownerOf, serverRunsOn, startRunFor } from './runs-api.js'
import { autoSettingsFor, listAccounts, loadAutoSettings, saveAutoSettings } from './youtube-auto.js'
import { seriesPassConfigured } from './series-pass.js'
import { loadAllSeries, publicSeries, saveSeries } from './series.js'

/** True when this deployment can run daily series: server videos, plus the pass secret shared with Railway. */
export function seriesAvailable() {
  return serverRunsOn() && seriesPassConfigured()
}

/** A channel as an episode is made from it. Throws when its settings can't be read (never quietly another style). */
export function channelForSeries(stored) {
  return normalizeChannel(mcpFromStored(stored))
}

/** Credits an episode needs, and whether the plan allows its length. */
export function episodeEstimate(channel, user) {
  let tier = ''
  try { tier = resolveAccess(user)?.tier || '' } catch (_) {}
  const est = estimateFor(channel, channel.durationId, tier)
  const max = entitlementsFor(tier || 'plus')?.max_video_length_seconds
  return { credits: est.credits, tooLong: !!(max && (secondsFromDurationId(channel.durationId) || 0) > max) }
}

/**
 * The site a series episode calls back for its steps. The every-minute job may reach this deployment on another
 * address, so production uses the public one, where every other video's steps go too.
 */
export function seriesOrigin(fallback, env = process.env) {
  const set = String(env.SERIES_ORIGIN || '').trim().replace(/\/+$/, '')
  if (/^https:\/\//.test(set)) return set
  return env.VERCEL_ENV === 'production' ? 'https://www.tubeops.pro' : fallback
}

/** Can this channel's episodes post? 'ok', 'off' (automatic uploads off) or 'reconnect'. */
export async function uploadsReady(owner, channel) {
  const s = await autoSettingsFor(owner, channel)
  if (!s) return 'off'
  const acct = (await listAccounts(owner)).find((a) => a.id === s.account)
  return !acct || acct.needsReconnect ? 'reconnect' : 'ok'
}

/** Everything lib/series.js makeEpisode reaches outside itself, for the live job. */
export function seriesDeps({ origin, ideas }) {
  origin = seriesOrigin(origin)
  return {
    uploadsReady,
    requireUser: (pass) => requireUser(null, pass),
    ownerOf,
    accountView,
    loadChannels: (owner) => loadStoredChannels(owner),
    channelOf: channelForSeries,
    estimate: episodeEstimate,
    runSettings,
    ideas,
    startRun: ({ user, token, settings, series }) => startRunFor({ user, token, settings, origin, series }),
  }
}

/** Recent episodes of each series, for the channel page: what they're called, where they stand, the video. */
async function recentEpisodes(owner, all) {
  const out = {}
  await Promise.all(Object.entries(all).map(async ([channel, s]) => {
    const started = s.history.filter((h) => h.status === 'started' && h.runId).slice(0, 8)
    const rows = await Promise.all(started.map(async (h) => {
      const run = await kvGetJson('vrun:' + h.runId).catch(() => null)
      if (!run || run.owner !== owner) return null
      return {
        runId: run.id,
        day: h.day,
        topic: h.topic,
        title: run.script?.title || h.topic,
        status: run.status,
        error: run.status === 'error' ? String(run.error || '').slice(0, 200) : '',
        videoUrl: run.videoUrl || '',
        thumbUrl: run.thumbUrl || (run.scenes || []).find((x) => x.image)?.image || '',
        at: run.created || h.at || 0,
      }
    }))
    out[channel] = rows.filter(Boolean)
  }))
  return out
}

export async function handleSeries(req, res, user) {
  const owner = ownerOf(user)
  try {
    if (req.method === 'POST') {
      const body = await readJson(req)
      const channel = String(body?.channel || '').slice(0, 80)
      const want = body?.series || {}
      if (want.on) {
        if (!seriesAvailable()) return send(res, 501, { error: 'Daily series aren’t switched on for TubeOps yet.', code: 'series_off' })
        const plan = evaluatePlan(user)
        if (!plan.ok) { const http = toHttp(plan); return send(res, http.status, http.body) }
        if (!(await loadStoredChannels(owner)).some((c) => c.id === channel)) return send(res, 404, { error: 'That channel isn’t saved yet. Open it once, then try again.' })
        // Episodes post through the channel's automatic YouTube uploads, on the series' daily time.
        const accounts = await listAccounts(owner)
        const auto = (await loadAutoSettings(owner))[channel]
        const usable = (id) => accounts.some((a) => a.id === id && !a.needsReconnect)
        const account = auto?.account && usable(auto.account) ? auto.account : accounts.find((a) => !a.needsReconnect)?.id
        if (!account) return send(res, 409, { error: 'Connect this channel to YouTube first.', code: 'not_connected' })
        const saved = await saveSeries({ owner, uid: String(user?.id || ''), email: String(user?.email || '') }, channel, want)
        const upload = await saveAutoSettings(owner, channel, { ...(auto || {}), on: true, account, mode: 'schedule', time: saved.time, tz: saved.tz })
        return send(res, 200, { channel, series: publicSeries(saved), upload })
      }
      const saved = await saveSeries({ owner, uid: String(user?.id || ''), email: String(user?.email || '') }, channel, { ...want, on: false })
      return send(res, 200, { channel, series: publicSeries(saved) })
    }
    const all = await loadAllSeries(owner)
    return send(res, 200, {
      available: seriesAvailable(),
      series: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, publicSeries(v)])),
      episodes: await recentEpisodes(owner, all),
    })
  } catch (e) {
    return send(res, e.status || 500, { error: e.message || 'Could not load the series' })
  }
}
