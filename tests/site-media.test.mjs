import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const BRAND = 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/site/brand/'
const FILES = ['vidso-logo.png', 'favicon.ico', 'favicon-16x16.png', 'favicon-32x32.png', 'apple-touch-icon.png', 'og-image-v3.jpg']

test('the logo, icons and share image load from Cloudflare everywhere', () => {
  for (const p of ['404.html', '500.html', 'auth.html', 'brand.js', 'connect/index.html', 'dashboard/index.html', 'home/index.html', 'lib/app-sidebar.js', 'lib/brand-assets.js', 'spin/index.html']) {
    const s = read(p)
    for (const f of FILES) for (const m of s.matchAll(new RegExp(`[^"'\\s(]*/${f.replace(/\./g, '\\.')}`, 'g'))) assert.equal(m[0], BRAND + f, p)
  }
})

test('their old addresses go to Cloudflare too', () => {
  const { redirects } = JSON.parse(read('vercel.json'))
  for (const f of FILES) {
    const r = redirects.find((x) => x.source === '/' + f.replace(/\./g, '\\.'))
    assert.deepEqual([r?.destination, r?.permanent], [BRAND + f, false], f)
  }
})
