import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { bannerOnce } from '../lib/banner-once.js'

function browser({ full = false } = {}) {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('full'); m.set(k, v) }, removeItem: (k) => m.delete(k) }
}
const JOB = { statusUrl: 's', responseUrl: 'r', handle: 'h' }
/** Counts how many banners are paid for. */
function shop({ end = async () => ({ urls: ['https://b'] }), wait = async () => ({ urls: ['https://b'] }), refuse = null } = {}) {
  const s = { bought: 0, waited: 0 }
  s.start = async (onStart) => { if (refuse) throw refuse; s.bought++; onStart(JOB); return end() }
  s.wait = async (job) => { s.waited++; assert.deepEqual(job, JOB); return wait() }
  return s
}
const visit = (s, store, more = {}) => bannerOnce({ key: 'k', start: s.start, wait: s.wait, store, ...more }).catch(() => '')

test('a banner is bought once, however many times the page is opened', async () => {
  const store = browser(); const s = shop()
  for (let k = 0; k < 5; k++) assert.equal(await visit(s, store), 'https://b')
  assert.deepEqual([s.bought, s.waited], [1, 0])
})

test('leaving while it is being drawn picks up the same banner next time', async () => {
  const store = browser()
  const s = shop({ end: () => new Promise(() => {}) }) // the page closes: this never comes back
  visit(s, store)
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(await visit(s, store), 'https://b')
  assert.equal(await visit(s, store), 'https://b')
  assert.deepEqual([s.bought, s.waited], [1, 1])
})

test('a second tab, a failure, a timeout or a dropped connection never buys another', async () => {
  const store = browser()
  let finish
  const s = shop({ end: () => new Promise((r) => { finish = r }) })
  const first = visit(s, store)
  await visit(s, store)
  finish({ urls: ['https://b'] }); await first
  assert.equal(s.bought, 1)

  for (const end of [
    async () => { throw Object.assign(new Error('failed'), { status: 422 }) },
    async () => { throw new Error('Timed out') },
    async () => ({ urls: [] }),
  ]) {
    const st = browser(); const x = shop({ end, wait: async () => { throw new Error('still running') } })
    for (let k = 0; k < 4; k++) assert.equal(await visit(x, st), '')
    assert.equal(x.bought, 1)
  }
  const st = browser(); const lost = shop({ refuse: new Error('network') }); let tries = 0
  const counted = { ...lost, start: async (f) => { tries++; return lost.start(f) } }
  for (let k = 0; k < 3; k++) await visit(counted, st)
  assert.equal(tries, 1, 'it may have started, so it is not asked for again')
})

test('a job that is too old, or that fal says failed, is given up without buying another', async () => {
  const st = browser()
  const s = shop({ end: async () => { throw new Error('Timed out') } })
  await visit(s, st, { now: 1000 })
  assert.equal(await visit(s, st, { now: 1000 + 4 * 864e5 }), '')
  assert.deepEqual([s.bought, s.waited], [1, 0])
  const st2 = browser()
  const x = shop({ end: async () => { throw new Error('Timed out') }, wait: async () => { throw Object.assign(new Error('failed'), { status: 422 }) } })
  for (let k = 0; k < 4; k++) await visit(x, st2)
  assert.deepEqual([x.bought, x.waited], [1, 1])
})

test('one that was refused before it started can be tried again, and nothing is bought with nowhere to keep the note', async () => {
  const st = browser()
  await visit(shop({ refuse: Object.assign(new Error('no credits'), { status: 402 }) }), st)
  const s = shop()
  assert.equal(await visit(s, st), 'https://b')
  assert.equal(s.bought, 1)
  for (const store of [browser({ full: true }), { getItem() { throw new Error('blocked') } }]) {
    const none = shop()
    assert.equal(await visit(none, store), '')
    assert.equal(none.bought, 0)
  }
})

test('the app makes channel banners only this way', () => {
  const page = fs.readFileSync('dashboard/index.html', 'utf8')
  assert.equal((page.match(/model: BANNER_MODEL/g) || []).length, 1)
  assert.match(page.slice(page.indexOf('window.fvEnsureChannelBanner')), /^[\s\S]{0,700}await bannerOnce\(\{/)
  const api = fs.readFileSync('api.js', 'utf8')
  const wait = api.slice(api.indexOf('async function waitForFal'), api.indexOf('function generateImageFal'))
  assert.doesNotMatch(wait, /\/api\/generate\/image'\)/)
})
