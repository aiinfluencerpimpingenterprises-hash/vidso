import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { CAPTION_LOOKS, TUBEOPS_OPEN_TOOLS, estimateFor, lengthFrom, normalizeChannel, publicVideo, runSettings, runTubeopsMcpTool, styleFrom, tubeopsMcpTools } from '../lib/tubeops-mcp.js'
import { VISUAL_STYLES } from '../lib/visual-styles.js'
import { allowedRedirectUri } from '../lib/mcp-oauth.js'

test('the connector offers the AI-video flow only', () => {
  const names = tubeopsMcpTools().map((t) => t.name)
  for (const n of ['create_channel', 'list_narrators', 'video_options', 'topic_ideas', 'estimate_video', 'start_video', 'video_status', 'cancel_video']) assert.ok(names.includes(n), n)
  for (const n of names) assert.doesNotMatch(n, /clip|broll|download|reframe|commentary|ranking/)
  // Making or stopping a video needs a plan; looking around and setting up don't.
  assert.ok(!TUBEOPS_OPEN_TOOLS.has('start_video'))
  assert.ok(!TUBEOPS_OPEN_TOOLS.has('cancel_video'))
  for (const t of tubeopsMcpTools()) assert.equal(t.inputSchema.type, 'object', t.name)
})

test('lengths, styles and channels are read the way people say them', () => {
  assert.equal(lengthFrom('3 min'), 'long_180')
  assert.equal(lengthFrom('90s'), 'shorts_90')
  assert.equal(lengthFrom('8'), 'long_510')
  assert.equal(lengthFrom('long_300'), 'long_300')
  assert.equal(lengthFrom('60 seconds'), 'shorts_60')
  assert.throws(() => lengthFrom('forever'))
  assert.equal(styleFrom(''), 'stickman_cartoon')
  assert.equal(styleFrom(VISUAL_STYLES[0].name), VISUAL_STYLES[0].id)
  assert.throws(() => styleFrom('nope nope'))
  const short = normalizeChannel({ name: 'Deep sea', about: 'Ocean mysteries', length: '60s' })
  assert.equal(short.aspect, '9:16')
  assert.equal(short.durationId, 'shorts_60')
  assert.match(short.id, /^m[0-9a-f]{10}$/)
})

test('a channel becomes the same run settings the app sends', () => {
  const ch = normalizeChannel({ name: 'History', about: 'Ancient life', style: 'comic', voiceId: 'v1', durationId: 'long_300', captions: 'hormozi' })
  const s = runSettings(ch, { topic: 'What Romans ate' })
  assert.equal(s.topic, 'What Romans ate')
  assert.equal(s.channel, ch.id)
  assert.equal(s.durationSeconds, 300)
  assert.equal(s.aspect, '16:9')
  assert.equal(s.voiceId, 'v1')
  assert.deepEqual(s.visual, { style: 'comic', mode: 'cheapest', pace: 'normal', characterUrl: '', characterDesc: '' })
  assert.equal(s.caption.font, CAPTION_LOOKS.hormozi.font)
  assert.equal(s.captionUpper, true)
  // A Short of a long-video channel is tall.
  assert.equal(runSettings(ch, { topic: 'x', durationId: 'shorts_30' }).aspect, '9:16')
  const off = runSettings(normalizeChannel({ name: 'x', captions: 'none' }), { topic: 'x' })
  assert.equal(off.captions, false)
  assert.equal(off.caption, null)
  assert.ok(estimateFor(ch, 'long_300').credits > 0)
})

test('a finished video gives Claude its link', () => {
  const v = publicVideo({ id: 'r1', stage: 'done', status: 'done', topic: 't', channel: 'm1', durationId: 'long_180', aspect: '16:9', log: [{ text: 'Done' }], script: { title: 'T', options: [], sections: [{ heading: 'Intro' }] }, videoUrl: 'https://x/v.mp4' })
  assert.equal(v.video_url, 'https://x/v.mp4')
  assert.equal(v.title, 'T')
  assert.deepEqual(v.chapters, ['Intro'])
  assert.equal(publicVideo({ id: 'r2', stage: 'script', status: 'error', error: 'boom', log: [] }).error, 'boom')
})

test('unknown tools and signed-out calls are refused', async () => {
  await assert.rejects(() => runTubeopsMcpTool('clip_start', {}, { user: { id: 'u' } }), (e) => e.code === -32601)
  await assert.rejects(() => runTubeopsMcpTool('list_channels', {}, { user: {} }), /Sign in/)
})

test('ChatGPT and Claude may sign in, other sites may not', () => {
  assert.ok(allowedRedirectUri('https://chatgpt.com/connector_platform_oauth_redirect'))
  assert.ok(allowedRedirectUri('https://claude.ai/api/mcp/auth_callback'))
  assert.ok(allowedRedirectUri('http://localhost:33418/callback'))
  assert.ok(!allowedRedirectUri('https://evil.example/cb'))
})

test('the /mcp handler offers the new tools and keeps the old ones hidden', () => {
  const src = fs.readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  assert.match(src, /const LEGACY_MCP_TOOLS = false/)
  assert.match(src, /runTubeopsMcpTool\(name, args/)
})

test('a copy of the site without the gate secret saves finished videos through its own save-render route', async () => {
  const { _test } = await import('../lib/runs-api.js')
  const saved = process.env.TUBEOPS_GATE_SECRET
  delete process.env.TUBEOPS_GATE_SECRET
  const realFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ url: 'https://cdn/v.mp4' }), { status: 200 }) }
  try {
    const io = _test.makeIo({ origin: 'http://localhost:5173' }, 'tok')
    assert.equal(await io.saveRender('job123', 'My title'), 'https://cdn/v.mp4')
    assert.equal(calls[0].url, 'http://localhost:5173/api/youtube/runs?op=save-render')
    assert.deepEqual(calls[0].body, { jobId: 'job123', title: 'My title' })
  } finally {
    globalThis.fetch = realFetch
    if (saved != null) process.env.TUBEOPS_GATE_SECRET = saved
  }
})

test('a video asked to pause waits before narration and before drawing, and carries on when told', async () => {
  const { newRun, holdFor, continueHeld, advanceRun, publicRun } = await import('../lib/video-run.js')
  const { editScript, editScene } = await import('../lib/tubeops-mcp.js')
  const run = newRun({ id: 'r', owner: 'o', settings: { topic: 't', durationId: 'shorts_30', review: ['script', 'scenes', 'nonsense'] } })
  assert.deepEqual(run.settings.review, ['script', 'scenes'])
  // An app video never pauses.
  assert.equal(holdFor({ ...newRun({ id: 'x', settings: { topic: 't' } }), stage: 'media' }), '')
  run.stage = 'media'
  run.script = { title: 'Old', sections: [{ heading: 'A', text: 'one two three' }, { heading: 'B', text: 'four five' }] }
  const io = { now: () => 1, call: async () => { throw new Error('must not run') }, sleep: async () => {} }
  await advanceRun(run, io)
  assert.equal(run.hold, 'script')
  assert.equal(run.stage, 'media')
  editScript(run, { section_number: 2, text: 'a brand new ending' , title: 'New' })
  assert.equal(run.script.sections[1].text, 'a brand new ending')
  assert.equal(run.script.title, 'New')
  assert.equal(run.script.full_script, 'one two three\n\na brand new ending')
  assert.throws(() => editScript(run, { section_number: 9, text: 'x' }))
  assert.throws(() => editScript(run, { sections: [{ text: 'word '.repeat(400) }] }), /too long/)
  assert.throws(() => editScene(run, { scene_number: 1, picture: 'a cat on a roof' }), /not waiting/)
  assert.ok(continueHeld(run))
  assert.equal(run.hold, '')
  assert.equal(holdFor(run), '')
  // Scenes planned, nothing drawn yet.
  run.stage = 'scenes_draw'
  run.scenes = [{ i: 0, start: 0, end: 4, text: 'x', prompt: 'p', image: '' }]
  assert.equal(holdFor(run), 'scenes')
  run.hold = 'scenes'
  assert.equal(publicRun(run).sceneList[0].picture, 'p')
  editScene(run, { scene_number: 1, picture: 'a lighthouse at night' })
  assert.equal(run.scenes[0].prompt, 'a lighthouse at night')
  continueHeld(run)
  assert.equal(holdFor(run), '')
})

test('a Short comes out 9:16 even on a channel set to landscape, unless the video asks otherwise', async () => {
  const { aspectFrom } = await import('../lib/tubeops-mcp.js')
  const wideShorts = normalizeChannel({ name: 'Boom Bust Tales', aspect: '16:9', length: '30s' })
  assert.equal(wideShorts.aspect, '16:9')
  assert.equal(runSettings(wideShorts, { topic: 'x' }).aspect, '9:16')
  assert.equal(runSettings(wideShorts, { topic: 'x', aspect: '16:9' }).aspect, '16:9')
  assert.equal(runSettings(normalizeChannel({ name: 'x', length: '10 min' }), { topic: 'x' }).aspect, '16:9')
  assert.equal(aspectFrom('vertical'), '9:16')
  assert.equal(aspectFrom('landscape'), '16:9')
  assert.equal(aspectFrom(''), '')
  assert.throws(() => aspectFrom('square'))
  const start = tubeopsMcpTools().find((t) => t.name === 'start_video')
  assert.deepEqual(start.inputSchema.properties.aspect.enum, ['9:16', '16:9'])
  assert.match(start.description, /9:16/)
})

test('video tools show the in-chat card: a player when finished, with the thumbnail', async () => {
  const { videoCard } = await import('../lib/tubeops-mcp.js')
  const { VIDEO_CARD_URI, OPENAI_VIDEO_CARD_URI, readVideoCard, videoCardResources, VIDEO_CARD_HTML } = await import('../lib/tubeops-mcp-widget.js')
  // One card per video: start_video's card follows it and plays it; checks and carrying on add none.
  for (const n of ['start_video', 'make_thumbnail']) {
    const t = tubeopsMcpTools().find((x) => x.name === n)
    assert.equal(t._meta.ui.resourceUri, VIDEO_CARD_URI, n)
    assert.equal(t._meta['openai/outputTemplate'], OPENAI_VIDEO_CARD_URI, n)
    assert.equal(t.outputSchema.type, 'object', n)
  }
  for (const n of ['video_status', 'continue_video', 'list_videos']) assert.ok(!tubeopsMcpTools().find((x) => x.name === n)._meta, n)
  assert.ok(videoCardResources().some((r) => r.uri === VIDEO_CARD_URI))
  assert.ok(videoCardResources().some((r) => r.uri === OPENAI_VIDEO_CARD_URI))
  // A frame whose color-scheme differs from the chat's gets a white box behind it.
  assert.match(VIDEO_CARD_HTML, /color-scheme: light dark/)
  const page = readVideoCard(VIDEO_CARD_URI).contents[0]
  assert.equal(page.mimeType, 'text/html;profile=mcp-app')
  assert.ok(page._meta.ui.csp.resourceDomains.includes('https://*.r2.dev'))
  assert.match(VIDEO_CARD_HTML, /ui\/initialize/)
  assert.match(VIDEO_CARD_HTML, /<video/)
  assert.equal(readVideoCard('ui://other/x.html'), null)
  const done = videoCard({ id: 'r1', status: 'done', stage: 'done', aspect: '9:16', durationId: 'shorts_30', script: { title: 'T' }, videoUrl: 'https://x/v.mp4', log: [] }, { thumb: { url: 'https://x/t.jpg' } })
  assert.equal(done.videoUrl, 'https://x/v.mp4')
  assert.equal(done.thumbnailUrl, 'https://x/t.jpg')
  assert.equal(done.aspect, '9:16')
  assert.equal(done.progress, 100)
  const drawing = videoCard({ id: 'r2', status: 'running', stage: 'scenes_draw', aspect: '16:9', scenes: { total: 10, drawn: 5 }, log: [] })
  assert.equal(drawing.progress, 53)
  assert.equal(drawing.detail, '5 of 10 scenes drawn')
  assert.ok(!drawing.videoUrl)
})

test('the /mcp handler serves the card page', () => {
  const src = fs.readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  assert.match(src, /method === 'resources\/read'/)
  assert.match(src, /resources: \{ listChanged: false \}/)
})

test('Claude and ChatGPT get the TubeOps logo: an inline PNG of 128 px under 10 KB', async () => {
  const { TUBEOPS_MCP_ICONS } = await import('../lib/tubeops-mcp-icon.js')
  const inline = TUBEOPS_MCP_ICONS[0]
  assert.match(inline.src, /^data:image\/png;base64,/)
  assert.ok(Buffer.from(inline.src.split(',')[1], 'base64').length < 10 * 1024)
  const src = fs.readFileSync(new URL('../api/youtube/[...path].js', import.meta.url), 'utf8')
  assert.match(src, /icons: TUBEOPS_MCP_ICONS/)
})
