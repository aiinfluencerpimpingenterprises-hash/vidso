import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  FACELESS_CAPTION_FONT_GROUPS,
  captionFontList,
  captionGoogleFamilies,
  googleFontsStylesheetHref,
  DEFAULT_CAPTION_FONT_CSS,
} from '../lib/caption-fonts.js'

test('Long Form caption fonts include the requested families', () => {
  const labels = captionFontList().map((f) => f.label.toLowerCase())
  for (const name of [
    'DM Mono', 'Arial', 'Arial Black', 'DM Sans Black', 'Inter', 'LEMON MILK BOLD',
    'MADE Tommy', 'KOULEN', 'Times New Roman', 'Impact', 'Lilita One', 'Helvetica',
    'Georgia', 'Comic Sans MS', 'Roboto', 'Poppins', 'Playfair Display', 'Bebas Neue',
    'Oswald', 'Bangers', 'Pacifico', 'Fira Code', 'JetBrains Mono', 'Rubik Glitch',
  ]) {
    assert.ok(labels.includes(name.toLowerCase()), 'missing ' + name)
  }
  assert.ok(captionFontList().length > 150)
  assert.equal(DEFAULT_CAPTION_FONT_CSS, 'Bangers, cursive')
})

test('caption font labels are unique and Google CSS URLs are well formed', () => {
  const labels = captionFontList().map((f) => f.label.toLowerCase())
  assert.equal(labels.length, new Set(labels).size)
  const href = googleFontsStylesheetHref(['DM Sans', 'Press Start 2P'])
  assert.match(href, /^https:\/\/fonts\.googleapis\.com\/css2\?/)
  assert.ok(href.includes('family=DM+Sans'))
  assert.ok(href.includes('Press+Start+2P'))
  assert.ok(captionGoogleFamilies().includes('Inter'))
  assert.ok(FACELESS_CAPTION_FONT_GROUPS.some((g) => g.label === 'Handwriting'))
})

test('every caption look uses a font the renderer has, at a size that reads on a phone', async () => {
  const { readFileSync } = await import('node:fs')
  const { FACELESS_CAPTION_FONT_GROUPS } = await import('../lib/caption-fonts.js')
  const { CAPTION_STYLES } = await import('../lib/video-options.js')
  // One list for the app and the server (lib/video-options.js); the app's page uses it as is.
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(html, /const FV_CAPTION_LOOKS = CAPTION_LOOKS\n/)
  const table = readFileSync(new URL('../lib/video-options.js', import.meta.url), 'utf8')
  const looks = [...table.matchAll(/^  (\w+): \{ name: '([^']+)', font: '([^']+)', size: (\d+)/gm)]
  assert.equal(looks.length, 24)
  // Railway's fonts (src/assets/fonts in the backend): Cinzel and Silkscreen came with the Captions step's styles.
  const rendered = ['Anton', 'Bangers', 'Montserrat', 'Baloo 2', 'Permanent Marker', 'Luckiest Guy', 'TikTok Sans', 'Cinzel', 'Silkscreen']
  const inMenu = FACELESS_CAPTION_FONT_GROUPS.flatMap((g) => g.fonts.map((f) => f.label))
  for (const [, id, name, font, size] of looks) {
    assert.ok(rendered.includes(font), id + ' uses ' + font)
    assert.ok(inMenu.includes(font), id + ' is in the font menu')
    // The Captions-step styles are sized to what YouTube captions usually are (see lib/video-options.js); older looks keep theirs.
    if (!CAPTION_STYLES.includes(id)) assert.ok(Number(size) >= 50, id + ' size')
    assert.doesNotMatch(name, /serif|mono/i)
  }
})

test('the Explainer look sits low on the screen without punctuation, and every render sends those settings', async () => {
  const { readFileSync } = await import('node:fs')
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(readFileSync(new URL('../lib/video-options.js', import.meta.url), 'utf8'), /explainer: \{ name: 'Explainer', font: 'Baloo 2', size: 100,[^\n]*y: 0\.78, noPunct: true \}/)
  const { captionFx, CAPTION_LOOKS } = await import('../lib/video-options.js')
  assert.deepEqual(captionFx(CAPTION_LOOKS.explainer), { y: 0.78, noPunct: true })
  // Both the server-run settings and the in-tab render pass the look's extras to the renderer.
  assert.equal(html.match(/\.\.\.fvCaptionExtras\(\),/g).length, 2)
})

test('3D What-If videos default to Warren, read quicker and livelier, with Explainer captions', async () => {
  const { readFileSync } = await import('node:fs')
  const { styleKit } = await import('../lib/genre-kit.js')
  const { VOICE_SWITCH } = await import('../lib/voice-switch.js')
  const { normalizeVoiceSettings } = await import('../lib/voice-settings.js')
  const kit = styleKit('real_3d')
  assert.equal(VOICE_SWITCH.find((v) => v.newId === kit.voiceId)?.newName, 'Warren - Effortless and Cool')
  assert.equal(normalizeVoiceSettings(kit.settings).speed, 1.1) // within what the narrator accepts
  assert.equal(kit.captions, 'explainer')
  assert.equal(styleKit('watercolor'), null) // other styles keep their genre's narrator
  const html = readFileSync(new URL('../dashboard/index.html', import.meta.url), 'utf8')
  assert.match(html, /const kit = styleKit\(fvVisual\(\)\.style\)\n  if \(kit\) \{\n    try \{ window\.pickFvVoice\(kit\.voiceId\) \}/)
  assert.match(html, /kit \? \{ \.\.\.kit\.settings, use_speaker_boost: true \} : voiceSettingsFor\(fvChannelKey\(\)\)/)
})
