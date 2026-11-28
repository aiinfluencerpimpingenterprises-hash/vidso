/**
 * Builds lib/outlier-channels.js: the faceless long-form channels the Research
 * page watches for outliers, grouped by the niche ids in lib/niches.js.
 *
 * Each handle is opened once to get its channel id and name, and kept only if
 * its long-form feed (playlist UULF…) answers with at least 6 videos.
 * Handles that have since moved to another channel are caught by eye in the log. Run it
 * again to add channels: node scripts/build-outlier-seed.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Faceless (narrated, no presenter on camera) long-form channels, big and small.
// Entries are handles, or "name:Exact Channel Name" (found through YouTube search;
// among exact-name matches the one with the most-watched long-form feed wins).
const HANDLES = {
  history: ['name:Lore Explained', 'KingsandGenerals', 'EpicHistoryTV', 'FallofCivilizations', 'WeirdHistory', 'TimelineChannel', 'simplehistory', 'Knowledgia', 'HistoryMatters', 'toldinstone', 'VoicesofthePast', 'HistoriaCivilis', 'OverSimplified', 'TheHistoryGuyChannel'],
  military: ['name:Paint it', 'name:Dark Skies', 'TheOperationsRoom', 'CovertCabal', 'MilitaryAviationHistory', 'TheArmchairHistorian', 'ArmedForcesUpdate', 'simplehistory'],
  business: ['FortuneandFall', 'ModernMBA', 'BusinessCasual', 'LogicallyAnswered', 'MagnatesMedia', 'BrickImmortar', 'TheB1M', 'name:Megaprojects', 'Wendoverproductions', 'name:Moon'],
  psychology: ['BigBrainExplains', 'Psych2go', 'name:Sprouts', 'theschooloflifetv', 'name:Practical Psychology', 'name:The Art of Improvement', 'name:After Skool', 'PursuitofWonder', 'academyofideas'],
  space: ['UniverseUnfold', 'kurzgesagt', 'melodysheep', 'astrumspace', 'HistoryoftheUniverse', 'InsaneCuriosity', 'name:SEA', 'ScienceTime', 'AstrumEarth', 'name:Ridddle', 'name:What If', 'deepskyvideos'],
  philosophy: ['name:Philosophy Fanatic', 'Einzelganger', 'name:Eternalised', 'name:Philosophies for Life', 'name:After Skool', 'academyofideas', 'PursuitofWonder', 'theschooloflifetv'],
  crime: ['name:The Lost Discovery', 'LEMMiNO', 'MrNightmare', 'BarelySociable', 'Nexpo', 'FascinatingHorror', 'name:JCS - Criminal Psychology', 'name:Dr Insanity', 'ExploreWithUs', 'CoffeehouseCrime', 'LazyMasquerade', 'TheInfographicsShow', 'BlameitonJorge', 'name:Ridddle'],
  tech: ['EconomyMedia', 'ColdFusion', 'Asianometry', 'TechAltar', 'LogicallyAnswered', 'BranchEducation', 'Mustard', 'RealEngineering', 'name:Plainly Difficult'],
  finance: ['name:Little Bit Better', 'HowMoneyWorks', 'EconomicsExplained', 'MoneyMacro', 'TheSwedishInvestor', 'WallStreetMillennial', 'name:Moon', 'MagnatesMedia'],
  health: ['name:PhysiqueLab', 'WhatIveLearned', 'NucleusMedicalMedia', 'osmosis', 'TheInfographicsShow', 'name:Practical Psychology'],
  geography: ['GeographyByGeoff', 'RealLifeLore', 'halfasinteresting', 'PolyMatter', 'CaspianReport', 'Kraut_the_Parrot', 'Wendoverproductions', 'GeographyKing'],
}

const UA = { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en-US,en;q=0.9' }
const unescape = (t) => String(t || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')

async function feedStats(id) {
  const feed = await fetch('https://www.youtube.com/feeds/videos.xml?playlist_id=UULF' + id.slice(2), { headers: UA, signal: AbortSignal.timeout(12000) })
  if (!feed.ok) return { n: 0, median: 0 }
  const views = [...(await feed.text()).matchAll(/<media:statistics views="(\d+)"/g)].map((m) => Number(m[1])).sort((a, b) => a - b)
  return { n: views.length, median: views.length ? views[Math.floor(views.length / 2)] : 0 }
}

async function byHandle(handle) {
  const res = await fetch('https://www.youtube.com/@' + handle, { headers: UA, signal: AbortSignal.timeout(12000) })
  if (!res.ok) throw new Error('page ' + res.status)
  const html = await res.text()
  const id = (html.match(/"externalId":"(UC[\w-]{22})"/) || [])[1]
  if (!id) throw new Error('no id')
  const name = unescape((html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1]).trim()
  return [{ id, name }]
}

async function byName(name) {
  const url = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(name) + '&sp=EgIQAg%253D%253D'
  const html = await (await fetch(url, { headers: UA, signal: AbortSignal.timeout(12000) })).text()
  const found = [...html.matchAll(/"channelId":"(UC[\w-]{22})","title":\{"simpleText":"([^"]*)"/g)].map((m) => ({ id: m[1], name: unescape(m[2]).trim() }))
  const exact = found.filter((c, i) => c.name.toLowerCase() === name.toLowerCase() && found.findIndex((x) => x.id === c.id) === i)
  if (!exact.length) throw new Error('no exact match')
  return exact
}

async function resolve(entry) {
  const named = entry.startsWith('name:')
  const candidates = named ? await byName(entry.slice(5)) : await byHandle(entry)
  let best = null
  for (const c of candidates) {
    const st = await feedStats(c.id)
    if (st.n >= 6 && (!best || st.median > best.median)) best = { ...c, ...st }
  }
  if (!best) throw new Error('no long-form feed with 6+ videos')
  return { id: best.id, name: best.name, handle: named ? '' : entry, median: best.median }
}

const out = {}
const seen = new Map()
for (const [niche, list] of Object.entries(HANDLES)) {
  out[niche] = []
  for (const handle of list) {
    try {
      const ch = seen.get(handle) || await resolve(handle)
      seen.set(handle, ch)
      if (!out[niche].some((x) => x.id === ch.id)) out[niche].push(ch)
      console.log('ok  ', niche.padEnd(10), handle.padEnd(30), ch.name, '| median', ch.median)
    } catch (e) {
      console.log('skip', niche.padEnd(10), handle.padEnd(30), e.message)
    }
  }
}

const body = Object.entries(out).map(([niche, list]) =>
  `  ${niche}: [\n${list.map((c) => `    { id: '${c.id}', name: ${JSON.stringify(c.name)} },`).join('\n')}\n  ],`).join('\n')
const file = `/**
 * Faceless long-form channels the Research page watches, by niche id
 * (lib/niches.js). Generated by scripts/build-outlier-seed.mjs on ${new Date().toISOString().slice(0, 10)};
 * every channel answered with 6+ long-form videos on its public feed.
 */
export const OUTLIER_CHANNELS = {
${body}
}
`
fs.writeFileSync(path.join(ROOT, 'lib/outlier-channels.js'), file)
console.log('\nwrote lib/outlier-channels.js:', Object.values(out).reduce((n, l) => n + l.length, 0), 'channels')
