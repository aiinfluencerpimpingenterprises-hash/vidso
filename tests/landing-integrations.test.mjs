import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INTEGRATION_PROOF, mcpLandingUrl } from '../lib/landing-integrations.js'

test('landing MCP URL is the public TubeOps connector', () => {
  assert.equal(mcpLandingUrl(), 'https://www.tubeops.pro/mcp')
})

test('landing proof only ships Claude', () => {
  assert.ok(INTEGRATION_PROOF.claude.thumb.includes('claudemcpthumbnail.png'))
  assert.equal(INTEGRATION_PROOF.youtube, undefined)
})

test('the landing page offers one thing: AI videos, with Shorts only in their own section, and no MCP, stock footage or other tools on show', async () => {
  const { readFileSync } = await import('node:fs')
  const home = readFileSync(new URL('../home/index.html', import.meta.url), 'utf8')
  // The Claude / ChatGPT section (MCP) was added back on 3 Dec 2026 at the user's word, and redone as the MCP section on 5 Dec; it is checked on its own below.
  const shown = home.replace(/<!--[\s\S]*?-->/g, '').replace(/<section[^>]*\shidden[\s>][\s\S]*?<\/section>/g, '').replace(/<section class="lf-show is-flip ai-sec"[\s\S]*?<\/section>/, '').replace(/<section class="mcp-land"[\s\S]*?<\/section>\n<\/section>/, '').replace(/<a href="#mcp-connect" class="nav-mcp" data-nav-mcp[\s\S]*?<\/a>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script(?![^>]*ld\+json)[\s\S]*?<\/script>/g, '')
  assert.doesNotMatch(shown, /MCP|\/connect|B-roll|[Ss]tock (clips|footage)|AI intro/)
  // Shorts are a length of the same AI videos (15 to 90 seconds), shown in one section.
  const shorts = shown.match(/<section class="sv"[\s\S]*?<\/section>/g) || []
  assert.equal(shorts.length, 1)
  assert.equal((shorts[0].match(/class="sv-card"(?! aria-hidden)/g) || []).length, 9, 'nine Shorts (plus their looping copy)')
  assert.doesNotMatch(shown.replace(shorts[0], ''), /Shorts/)
  assert.match(shown, /id="pricingPlans"/)
})

test('each category has its own background, in 4K and 1080p, and only the picked one loads', async () => {
  const { readFileSync, existsSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
  const home = read('home/index.html')
  for (const c of ['education', 'history', 'kids', 'storytelling']) {
    assert.ok(home.includes(`data-manual data-cat="${c}" poster="https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/img/bg-${c}.jpg" data-src="https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/vid/bg-${c}.mp4" data-src4k="https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/site/vid/bg-${c}-4k.mp4"`), c)
    for (const f of [`img/bg-${c}.jpg`, `vid/bg-${c}.mp4`, `vid/bg-${c}-4k.mp4`]) assert.ok(existsSync(new URL('../home/' + f, import.meta.url)), f)
  }
  assert.doesNotMatch(home, /vid\/hero-(education|history|storytelling)\.mp4/)
  // The app sets a background's address in one place only: when it is the one on screen.
  const app = read('lib/channel-creator.js')
  assert.equal(app.slice(app.indexOf('function bannerVideo'), app.indexOf('function banner()')).includes('v.src ='), false)
})

test('History comes first and is lit on arrival, but only a clicked category decides the channel type', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
  const home = read('home/index.html')
  const tiles = [...home.matchAll(/class="lp-cat( is-on)?" role="radio" aria-checked="(true|false)" data-cat="(\w+)"/g)].map((m) => [m[3], !!m[1], m[2]])
  assert.deepEqual(tiles, [['history', true, 'true'], ['education', false, 'false'], ['kids', false, 'false'], ['storytelling', false, 'false'], ['documentary', false, 'false']])
  assert.match(home, /data-cat="history"[^>]*class="is-on"><\/video>/)
  assert.equal((home.match(/data-manual data-cat="\w+"[^>]*class="is-on"/g) || []).length, 1)
  assert.match(home, /id="lp-about"[^>]*placeholder="Channel about how ordinary people lived in ancient Rome"/)
  assert.match(home, /cat: picked,/)
  const app = read('lib/channel-creator.js')
  const cats = app.slice(app.indexOf('const HERO_CATS = ['), app.indexOf('const HERO_IDEAS'))
  // The app adds Documentary (real footage, Dec 2026) after the landing page's four.
  assert.deepEqual([...new Set([...cats.matchAll(/id: '(\w+)'/g)].map((m) => m[1]))], ['history', 'education', 'kids', 'storytelling', 'documentary'])

  // The real toTopic and applyChannel, run on their own with a channel agent that would answer "education".
  const cut = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)))
  const run = async (start, steps = [{}], agent = 'education') => {
    const make = new Function('c', 'agent', `
      const HERO_CATS = [{ id: 'history' }, { id: 'education' }, { id: 'kids' }, { id: 'storytelling' }]
      const heroCat = () => (HERO_CATS.some((x) => x.id === c.genre) ? c.genre : HERO_CATS[0].id)
      const genreById = (id) => (id ? { id } : null), nicheById = () => null, fallbackChannel = () => ({ name: 'N', topics: ['t'] })
      const GROUP_GENRE = {}, voiceGroupFor = () => '', topicGroupKnown = () => false
      let screen, showAll, asked = []
      const render = () => {}, fillDefaults = () => {}
      const suggest = async () => { asked.push(c.genrePicked ? c.genre : ''); applyChannel({ name: 'N', genre: c.genrePicked ? c.genre : agent, topics: ['a'] }); return true }
      ${cut('  function applyChannel(out)', '  const madeFor = ')}
      ${cut('  const madeFor = ', '  async function toTopic()')}
      ${cut('  async function toTopic()', '  /** The style, angle and captions')}
      return { toTopic, asked }`)
    const c = { genre: '', about: 'how black holes work', nicheId: '', name: '', topics: [], topic: '', reference: null, made: '', ...start }
    const m = make(c, agent)
    for (const s of steps) { Object.assign(c, s); await m.toTopic() }
    return [c.genre, m.asked.length]
  }
  assert.deepEqual(await run({}), ['education', 1]) // nothing clicked: the idea decides, not the lit History tile
  assert.deepEqual(await run({}, [{}], ''), ['history', 1]) // and nothing to go on: the lit tile
  assert.deepEqual(await run({ genre: 'history', genrePicked: true }), ['history', 1]) // clicked History stays History
  assert.deepEqual(await run({ genre: 'kids', genrePicked: true, reference: { title: 'X' } }), ['kids', 1]) // even with a reference
  assert.deepEqual(await run({ genre: 'mystery', reference: { title: 'X' } }, [{}, {}]), ['mystery', 1]) // a read type survives Back and Next
  assert.deepEqual(await run({}, [{}, {}]), ['education', 1]) // Back and Next with the same idea makes nothing again
  assert.deepEqual(await run({}, [{}, { about: 'ancient Rome' }]), ['education', 2]) // a new idea is decided again
  assert.deepEqual(await run({}, [{}, { genre: 'kids', genrePicked: true, genreAuto: false }]), ['kids', 2]) // then clicking one wins
})

test('the phone start screen is the same on the landing page and in the app, and loads only what it shows', async () => {
  const { readFileSync, existsSync } = await import('node:fs')
  const ph = await import('../lib/phone-hero.js')
  const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8')
  const home = read('home/index.html'); const app = read('lib/channel-creator.js')
  // The landing page's markup is written out, so the first paint has it: it must match what the module makes.
  for (const html of [ph.phoneBgHtml(), ph.phoneCardsHtml('history'), ph.phoneButtonsHtml(), ph.phoneSheetsHtml('history')]) assert.ok(home.includes(html))
  // The app's carousel is the landing page's five, Documentary included (APP_CATS is PHONE_CATS).
  for (const f of ['phoneBgHtml()', 'phoneCardsHtml(heroCat(), APP_CATS)', 'phoneButtonsHtml()', 'phoneSheetsHtml(heroCat(), APP_CATS)']) assert.ok(app.includes('${' + f + '}'), f)
  assert.match(app, /const APP_CATS = PHONE_CATS/)
  assert.deepEqual(ph.PHONE_CATS.map((c) => c.id), ['history', 'education', 'kids', 'storytelling', 'documentary'])
  for (const f of ['home/index.html', 'dashboard/index.html']) assert.ok(read(f).includes('/lib/phone-hero.css'), f)
  // Same types in the same order everywhere.
  const tiles = [...home.matchAll(/class="lp-cat[^>]*data-cat="(\w+)"/g)].map((m) => m[1])
  assert.deepEqual(ph.PHONE_CATS.map((c) => c.id), tiles)
  for (const id of tiles) for (const f of [`img/card-${id}.jpg`, `vid/card-${id}.mp4`]) assert.ok(existsSync(new URL('../home/' + f, import.meta.url)), f)
  // Whichever is in the middle, one card sits on each side and two wait at the back.
  for (const a of tiles) assert.deepEqual(tiles.map((x) => ph.cardPlace(x, a)).sort(), ['c', 'h', 'h', 'l', 'r'])
  assert.equal(ph.cardPlace('history', 'history'), 'c')
  // The hidden 14.7 MB video never starts by itself.
  const ex = home.match(/<video[^>]*explainer\.mp4[^>]*>/)[0]
  assert.match(ex, /preload="none"/); assert.doesNotMatch(ex, /autoplay/)
  assert.doesNotMatch(home, /hero-mgrid|lp-mcard|show-cats/)
})

test('a new account sees its own letter during setup, never a question mark', async () => {
  const { readFileSync } = await import('node:fs')
  const src = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.doesNotMatch(src, /id="(user|settings)-avatar"[^>]*>\?</)
  const fn = (name) => src.match(new RegExp(`\\nfunction ${name}\\(\\) \\{[\\s\\S]*?\\n\\}\\n`))[0]
  const run = (payload) => {
    const els = {}
    const document = { getElementById: (id) => (els[id] ||= { textContent: 'icon' }), documentElement: { classList: { remove() {} } }, body: { classList: { remove() {} } } }
    els['onboarding-modal'] = null
    const token = payload && `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.x`
    let shownAtSetup = null
    // Setup opens inside revealOnboardingNow: the letter has to be there by then.
    new Function('document', 'getToken', 'withCompedPlan', 'uiPreviewMode', 'obForcePreview', 'obShouldAutoOpen', 'maybeShowOnboarding',
      `let currentUser = null\n${fn('userStubFromToken')}${fn('showAccountName')}${fn('revealOnboardingNow')}\nrevealOnboardingNow()`)(
      document, () => token, (u) => u, () => false, () => false, () => true, () => { shownAtSetup = els['user-avatar']?.textContent })
    return { letter: shownAtSetup, name: els['user-name']?.textContent, email: els['user-email']?.textContent }
  }
  assert.deepEqual(run({ sub: '1', email: 'sam@example.com', user_metadata: { name: 'Élodie' } }), { letter: 'É', name: 'Élodie', email: 'sam@example.com' })
  assert.equal(run({ sub: '1', email: 'sam@example.com' }).letter, 'S')
  assert.notEqual(run(null).letter, '?')
})

test('the long-form films show every style once, current and new', async () => {
  const { readFileSync } = await import('node:fs')
  const { VISUAL_STYLES: ALL_SOLD, NEXT_STYLES } = await import('../lib/visual-styles.js')
  // Documentaries (real footage) have their own three cards, labelled "Real footage".
  const VISUAL_STYLES = ALL_SOLD.filter((s) => !s.footage)
  const home = readFileSync(new URL('../home/index.html', import.meta.url), 'utf8')
  const made = home.slice(home.indexOf('<section class="ph-made"'), home.indexOf('<section class="lf-meet"'))
  const styles = [...made.matchAll(/<small>[^<·]+· ([^<]+)<\/small>/g)].map((m) => m[1]).filter((x) => x !== 'Real footage').sort()
  assert.equal((made.match(/<small>Documentary · Real footage<\/small>/g) || []).length, 3)
  assert.deepEqual(styles, [...VISUAL_STYLES, ...NEXT_STYLES].map((s) => s.name).sort())
})

test('the films grid shows two rows, then See more; Meet your agents and the two feature sections follow it', async () => {
  const { readFileSync } = await import('node:fs')
  const home = readFileSync(new URL('../home/index.html', import.meta.url), 'utf8')
  const at = (x) => home.indexOf(x)
  assert.ok(at('<section class="ph-made"') < at('<section class="lf-meet"') && at('<section class="lf-meet"') < at('aria-labelledby="ps-h"') && at('aria-labelledby="ps-h"') < at('<section class="sv"') && at('<section class="sv"') < at('aria-labelledby="ds-h"'))
  // Shorts: one moving row, the nine cards written twice so it loops, the copy hidden from screen readers.
  const sv = home.slice(at('<section class="sv"'), home.indexOf('</section>', at('<section class="sv"')))
  assert.equal((sv.match(/class="sv-card"(?! aria-hidden)/g) || []).length, 9)
  assert.equal((sv.match(/class="sv-card" aria-hidden="true" tabindex="-1"/g) || []).length, 9)
  assert.match(home, /@keyframes sv-run\{to\{transform:translateX\(-50%\)\}\}/)
  assert.match(home, /<button type="button" class="ph-more" data-ph-more aria-expanded="false">See more<\/button>/)
  assert.match(home, /@media\(min-width:901px\)\{\.ph-made:not\(\.is-open\) \.ph-vid:nth-child\(n\+8\)\{display:none\}\}/)
  // Only what the app does today: no auto-posting, other platforms or MCP.
  const show = home.slice(at('aria-labelledby="ps-h"'), at('<section class="lf-show is-flip ai-sec"'))
  for (const word of ['TikTok', 'Instagram', 'ChatGPT', 'schedule', 'auto-post']) assert.doesNotMatch(show.replace(/<!--[\s\S]*?-->/g, ''), new RegExp(word, 'i'), word)
})

test('the Claude / ChatGPT section sits under the niches one, and says MCP must work before it goes live', async () => {
  const { readFileSync } = await import('node:fs')
  const home = readFileSync(new URL('../home/index.html', import.meta.url), 'utf8')
  const at = (x) => home.indexOf(x)
  assert.ok(at('<section class="lf-niches"') < at('aria-labelledby="ai-h"') && at('aria-labelledby="ai-h"') < at('<section class="lf-reel"'))
  assert.match(home, /<h2 id="ai-h">Make videos from<br><em>Claude or ChatGPT<\/em><\/h2>/)
  assert.match(home, /MCP is still switched off[\s\S]{0,120}it has to work before this goes live/)
  assert.match(home, /data-ai="claude"[\s\S]*data-ai="chatgpt"/)
})

test('the MCP section (5 Dec 2026) sits under the niches one, with the same steps as the app and the plan note', async () => {
  const { readFileSync } = await import('node:fs')
  const home = readFileSync(new URL('../home/index.html', import.meta.url), 'utf8')
  const at = (x) => home.indexOf(x)
  assert.ok(at('<section class="lf-niches"') < at('id="mcp-connect"') && at('id="mcp-connect"') < at('<section class="lf-reel"'))
  assert.match(home, /<section class="lf-show is-flip ai-sec" aria-labelledby="ai-h" hidden>/)
  assert.match(home, /TubeOps MCP for <span data-mp-name>Claude<\/span>/)
  assert.match(home, /data-mp-tab="claude"[\s\S]*data-mp-tab="chatgpt"[\s\S]*data-mp-tab="code"/)
  assert.match(home, /connectorName=TubeOps&amp;connectorUrl=https%3A%2F%2Fwww\.tubeops\.pro%2Fmcp/)
  assert.match(home, /Works with any paid TubeOps plan\. <a href="#pricing">See plans<\/a>/)
  // The top bar (and the phone menu) links to it.
  assert.equal((home.match(/<a href="#mcp-connect" class="nav-mcp" data-nav-mcp/g) || []).length, 2)
})
