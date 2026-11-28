/**
 * Adds each watched channel's avatar and subscriber count (as shown on its
 * channel page today) to lib/outlier-channels.js, for the Research cards.
 * Run after build-outlier-seed.mjs: node scripts/add-outlier-avatars.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { OUTLIER_CHANNELS } from '../lib/outlier-channels.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const UA = { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en-US,en;q=0.9' }

const info = new Map()
const ids = [...new Set(Object.values(OUTLIER_CHANNELS).flat().map((c) => c.id))]
let i = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  while (i < ids.length) {
    const id = ids[i++]
    try {
      const html = await (await fetch('https://www.youtube.com/channel/' + id, { headers: UA, signal: AbortSignal.timeout(12000) })).text()
      const img = (html.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || ''
      const subs = (html.match(/([\d.,]+[KMB]?) subscribers/) || [])[1] || ''
      // A small square avatar is plenty for the cards.
      info.set(id, { avatar: img.replace(/=s\d+-c-k.*$/, '=s88-c-k-c0x00ffffff-no-rj'), subs })
      console.log('ok  ', id, subs, img ? 'avatar' : 'no avatar')
    } catch (e) {
      console.log('skip', id, e.message)
    }
  }
}))

const src = fs.readFileSync(path.join(ROOT, 'lib/outlier-channels.js'), 'utf8')
const out = src.replace(/\{ id: '(UC[\w-]{22})', name: ("(?:[^"\\]|\\.)*")(?:, avatar: "[^"]*")?(?:, subs: "[^"]*")? \}/g, (m, id, name) => {
  const x = info.get(id)
  if (!x) return m
  return `{ id: '${id}', name: ${name}, avatar: ${JSON.stringify(x.avatar)}, subs: ${JSON.stringify(x.subs)} }`
}).replace(/every channel answered with 6\+ long-form videos on its public feed\./, 'every channel answered with 6+ long-form videos on its public feed.\n * Avatars and subscriber counts: scripts/add-outlier-avatars.mjs (' + new Date().toISOString().slice(0, 10) + ').')
fs.writeFileSync(path.join(ROOT, 'lib/outlier-channels.js'), out)
console.log('\nupdated', info.size, 'of', ids.length, 'channels')
