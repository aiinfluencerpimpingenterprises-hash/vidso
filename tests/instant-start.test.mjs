import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const saved = new Map()
globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, String(v)), removeItem: (k) => saved.delete(k) }
const KEY = 'tubeops_credit_hold'
let n = 0
const fresh = () => import('../lib/credit-hold.js?page=' + (++n)) // a newly loaded page
const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')

test('the whole cost comes off at once, and real charges use it up instead of adding to it', async () => {
  const { startHold, pendingCredits } = await fresh()
  const h = startHold({ who: 'a', cost: 339, used: 1000 })
  const shown = (used) => 2000 - used - pendingCredits(h, used)
  assert.equal(shown(1000), 661)
  for (const used of [1024, 1100, 1338, 1339]) assert.equal(shown(used), 661)
  assert.equal(shown(1350), 650, 'it cost more: the real balance')
  // Upgrading part-way gives more credits; the hold doesn't hide them.
  assert.equal(5000 - 1100 - pendingCredits(h, 1100), 3661)
  assert.equal(pendingCredits(h, 5), 0, 'a new month has begun')
  for (const bad of [null, undefined, '', 'x', NaN]) assert.equal(pendingCredits(h, bad), 0)
  assert.equal(pendingCredits(null, 1000), 0)
})

test('nothing is held without an account, a cost or a known balance', async () => {
  const { startHold, getHold } = await fresh()
  for (const bad of [{}, { who: 'a', cost: 10 }, { who: '', cost: 10, used: 0 }, { who: 'a', cost: 0, used: 0 }, { who: 'a', cost: 10, used: null }]) {
    assert.equal(startHold(bad), null)
    assert.equal(getHold('a'), null)
  }
  assert.ok(startHold({ who: 'a', cost: 10, used: 0 }), 'nothing used yet is fine')
})

test('only a video that outlives the page keeps its hold through a reload, for the same account, for a while', async () => {
  saved.clear()
  let m = await fresh()
  const h = m.startHold({ who: 'a', cost: 339, used: 100 })
  assert.equal(saved.has(KEY), false, 'not started yet: a reload leaves nothing held')
  m.updateHold(h, { runId: 'r1' })
  m.updateHold(h, { settling: true })
  m = await fresh()
  assert.equal(m.getHold('a').runId, 'r1')
  assert.equal(m.getHold('a').settling, undefined, 'the next page can still finish the job')
  assert.equal(m.getHold('b'), null, 'never someone else')
  assert.equal(m.getHold('a', Date.now() + 4 * 3600 * 1000), null)
  assert.equal(saved.has(KEY), false)
  for (const bad of ['not json', '{}', '{"who":"a","cost":5,"used":1}', 'null']) { saved.set(KEY, bad); assert.equal((await fresh()).getHold('a'), null) }
  globalThis.localStorage.setItem = () => { throw new Error('full') }
  assert.doesNotThrow(() => m.updateHold(m.startHold({ who: 'a', cost: 5, used: 1 }), { runId: 'r' }))
  globalThis.localStorage.setItem = (k, v) => saved.set(k, String(v))
})

test("an answer that arrives late never touches a newer video's hold", async () => {
  const { startHold, updateHold, clearHold, getHold } = await fresh()
  const old = startHold({ who: 'a', cost: 100, used: 0 })
  const next = startHold({ who: 'a', cost: 200, used: 100 })
  updateHold(old, { used: 999 })
  clearHold(old)
  assert.equal(getHold('a'), next)
  assert.equal(next.used, 100)
  clearHold(next)
  assert.equal(getHold('a'), null)
})

test('a video shows as being made before anything is waited for, and a second click does nothing', () => {
  const run = html.slice(html.indexOf('window.fvAgentsRun = async'), html.indexOf('async function fvBeginRun'))
  assert.match(run, /if \(fvState\.starting \|\| /)
  assert.doesNotMatch(run, /await /, 'nothing between the click and the making screen')
  const own = html.slice(html.indexOf('window.fvAgentsRunScript = async'), html.indexOf('async function fvBeginOwnScript'))
  assert.match(own, /if \(fvState\.starting \|\| /)
  assert.doesNotMatch(own, /await /)
  assert.ok(own.indexOf('if (manual) return fvBeginOwnScript') < own.indexOf('fvStarting('), 'using a script without making the video holds nothing')
  const starting = html.slice(html.indexOf('async function fvStarting('), html.indexOf('/** What is shown between the click'))
  assert.ok(starting.indexOf('fvState.starting = starting') < starting.indexOf('await work'))
  assert.ok(starting.indexOf('holdCredits(seconds)') < starting.indexOf('await work'))
  assert.match(starting, /catch \(e\) \{ err = e\?\.message/, 'never left starting')
})

test('the starting screen shows nothing from the video before it', () => {
  const src = html.slice(html.indexOf('function fvStartingState(local)'), html.indexOf('window.fvAgentsState = () =>'))
  const make = new Function('fvState', src + '; return fvStartingState')({ starting: { topic: 'New one', at: 5 } })
  const st = make({ script: { title: 'Old' }, renderUrl: 'https://x/old.mp4', renderSaved: 'https://x/old.mp4', thumb: { url: 'old' }, scenes: { images: ['old'] }, failed: { msg: 'old' }, log: [1], editId: 'old', voiceId: 'v1', crew: { editor: { state: 'done' } } })
  assert.doesNotMatch(JSON.stringify(st), /old/i)
  assert.deepEqual([st.running, st.starting, st.topic, st.startedAt, st.voiceId], [true, true, 'New one', 5, 'v1'])
})

test('every balance people see takes the hold off, and it is let go however the video ends', () => {
  const uses = [...html.matchAll(/quotaView\(/g)].length
  assert.equal(uses, 2, 'only quotaNow reads it directly')
  assert.match(html, /studio_credits_remaining\) - heldNow\(\)/)
  const fn = (name, end) => html.slice(html.indexOf(name), html.indexOf(end, html.indexOf(name)))
  assert.match(fn('function fvAttachServerRun', 'window.fvResumeServerRun = async'), /runId === run\.id\) settleHold\(\)/)
  assert.match(fn('window.fvResumeServerRun = async', 'window.fvCancelServerRun'), /h\.runId !== run\.id \|\| run\.status !== 'running'\)\) settleHold/)
  assert.match(fn('window.fvCancelServerRun = async', 'async function fvStartServerRun'), /settleHold\(\)/)
  assert.match(fn('function fvCrewStop', 'function fvCrewFail'), /!h\.runId\) settleHold/)
  const settle = fn('async function settleHold', '// A hold is let go')
  assert.ok(settle.indexOf('await refreshCredits()') < settle.indexOf('clearHold(of)'), 'the real balance first, so it never jumps up and back')
})

test('a start that fails says why on the channel page and gives back what was typed', () => {
  const brand = readFileSync(new URL('../lib/brand-studio.js', import.meta.url), 'utf8')
  const failed = brand.slice(brand.indexOf("addEventListener('tubeops:start-failed'"), brand.indexOf('// The Generating card turns'))
  assert.match(failed, /ep = \{ \.\.\.was\.ep, pop: '' \}/)
  assert.match(failed, /toast\(/)
  assert.match(brand, /addEventListener\('tubeops:started', \(\) => \{ asked = null \}\)/)
  assert.match(brand, /liveState\(\)\?\.starting \? 'Starting your video/)
  assert.match(readFileSync(new URL('../lib/channel-creator.js', import.meta.url), 'utf8'), /openChannel\?\.\(id, \{ live: true \}\)/)
})
