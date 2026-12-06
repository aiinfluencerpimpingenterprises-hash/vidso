import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { commonsCandidates, freeToUse, nasaCandidates, nasaVideoFile, pexelsCandidates } from '../lib/archive-search.js'
import { DOCUMENTARY_STYLE, DOC_BATCH, parseFootagePlan, parsePick, runDocumentaryFind, shortlist } from '../lib/documentary.js'
import { VISUAL_STYLES, planScenes, styleSample, usesFootage, visualStyleById } from '../lib/visual-styles.js'
import { estimateVideoCredits } from '../lib/studio-credits.js'
import { advanceRun, newRun } from '../lib/video-run.js'

const NASA = {
  collection: {
    items: [
      { href: 'http://images-assets.nasa.gov/video/A/collection.json', data: [{ media_type: 'video', title: 'Apollo 11 launch', date_created: '1969-07-16T00:00:00Z' }], links: [{ href: 'http://images-assets.nasa.gov/video/A/A~thumb.jpg', render: 'image' }] },
      { href: 'x', data: [{ media_type: 'image', title: 'Saturn V' }], links: [{ href: 'https://images-assets.nasa.gov/image/B/B~thumb.jpg', render: 'image' }] },
      { href: 'x', data: [{ media_type: 'audio', title: 'Sound' }], links: [{ href: 'https://a/c.jpg' }] },
    ],
  },
}
const commonsPage = (title, licence, extra = {}) => ({
  title: 'File:' + title,
  imageinfo: [{ url: 'https://upload.wikimedia.org/' + title, thumburl: 'https://upload.wikimedia.org/thumb/' + title, width: 2000, height: 1300, thumbwidth: 1280, thumbheight: 832, mime: 'image/jpeg', extmetadata: { LicenseShortName: { value: licence } }, ...extra }],
})
const COMMONS = { query: { pages: {
  1: commonsPage('Titanic_sinking.jpg', 'Public domain'),
  2: commonsPage('Modern_photo.jpg', 'CC BY-SA 4.0'),
  3: commonsPage('Tiny.jpg', 'CC0', { width: 300, height: 200 }),
  4: commonsPage('Logo.svg', 'Public domain', { mime: 'image/svg+xml' }),
} } }

test('archive results are only footage anyone may use, in one shape', () => {
  const nasa = nasaCandidates(NASA)
  assert.deepEqual(nasa.map((c) => [c.kind, c.source]), [['video', 'nasa'], ['photo', 'nasa']])
  assert.equal(nasa[0].url, '', 'a video\'s file is looked up only when it is picked')
  assert.equal(nasa[0].files, 'https://images-assets.nasa.gov/video/A/collection.json')
  assert.equal(nasa[1].url, 'https://images-assets.nasa.gov/image/B/B~large.jpg')
  assert.equal(nasaVideoFile(['http://x/a~orig.mp4', 'http://x/a~large.mp4', 'http://x/a.srt']), 'https://x/a~large.mp4', 'never the huge original')
  assert.equal(nasaVideoFile(['http://x/a~orig.mp4']), '')

  const commons = commonsCandidates(COMMONS)
  assert.deepEqual(commons.map((c) => c.title), ['Titanic sinking'], 'public domain only, big enough, a photo')
  assert.equal(commons[0].url, 'https://upload.wikimedia.org/thumb/Titanic_sinking.jpg')
  for (const ok of ['Public domain', 'CC0', 'PD-US', 'No restrictions']) assert.equal(freeToUse(ok), true, ok)
  for (const no of ['CC BY 4.0', 'CC BY-SA 3.0', 'Fair use', '']) assert.equal(freeToUse(no), false, no)

  assert.deepEqual(pexelsCandidates([{ url: 'http://p/1.mp4', preview: 'http://p/1.jpg', duration: 9, photographer: 'Ann' }, { preview: 'x' }]).map((c) => [c.url, c.credit]), [['https://p/1.mp4', 'Pexels / Ann']])
})

test('the plan and the pick are read safely, and a shot never gets a clip that is too short or already used', () => {
  const plan = parseFootagePlan('```json\n{"shots":[{"i":0,"archive":"Titanic 1912 \\"iceberg\\" sinking ship at night","stock":"ocean night","picture":"A ship"},{"i":9,"archive":"x"}]}\n```', new Set([0, 1]))
  assert.deepEqual(Object.keys(plan), ['0'], 'only the shots that were asked about')
  assert.equal(plan[0].archive, 'Titanic 1912 iceberg sinking ship at')
  assert.equal(parsePick('{"pick": 2}', 3), 2)
  for (const bad of ['{"pick": 4}', '{"pick": 0}', 'no', '{"pick":"x"}']) assert.equal(parsePick(bad, 3), 0, bad)

  const c = (over) => ({ source: 'pexels', kind: 'video', url: 'u' + Math.random(), thumb: 't' + Math.random(), width: 1920, height: 1080, duration: 10, ...over })
  const used = c({ source: 'nasa' })
  const list = shortlist([c({ duration: 3 }), used, c({ width: 1080, height: 1920 }), c({}), c({ source: 'commons', kind: 'photo' })], { seconds: 5, used: [used.url] })
  assert.deepEqual(list.map((x) => x.source), ['commons', 'pexels'], 'archive first; short, used and tall clips left out')
})

/** A fake world: the planner, the archives, Pexels and the vision model. */
function world({ pick = 1, plan = true } = {}) {
  const sent = []
  const fetchImpl = async (url, o = {}) => {
    const u = String(url)
    const body = o.body ? JSON.parse(o.body) : {}
    sent.push({ u, body })
    const json = (x, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => x })
    // A picked file is checked to download (a HEAD): every file here does.
    if (o.method === 'HEAD') return { ok: true, status: 200 }
    if (u === 'https://fal.run/fal-ai/any-llm') {
      if (!plan) return json({}, false)
      const ids = [...body.prompt.matchAll(/^(\d+): /gm)].map((m) => Number(m[1]))
      return json({ output: JSON.stringify({ shots: ids.map((i) => ({ i, archive: 'apollo ' + i, stock: 'rocket', picture: 'Drawn ' + i })) }) })
    }
    if (u === 'https://fal.run/fal-ai/any-llm/vision') return json({ output: `{"pick": ${pick}}` })
    if (u.startsWith('https://images-api.nasa.gov/search')) return json(NASA)
    if (u.startsWith('https://commons.wikimedia.org/')) return json(COMMONS)
    if (u.endsWith('/collection.json')) return json(['http://images-assets.nasa.gov/video/A/A~large.mp4'])
    return json({}, false)
  }
  return { sent, fetchImpl }
}

test('each shot gets real footage the vision model picked, nothing twice, and a picture to draw when none fits', async () => {
  const w = world()
  const shots = Array.from({ length: 3 }, (_, i) => ({ i, text: 'The rocket left the pad.', seconds: 5 }))
  const pexels = async () => [{ url: 'https://p/1.mp4', preview: 'https://p/1.jpg', duration: 12 }]
  const out = await runDocumentaryFind({ shots, topic: 'Apollo 11', falKey: 'k', pexels, fetchImpl: w.fetchImpl })
  assert.deepEqual(out.map((r) => r.kind), ['clip', 'clip', 'photo'], 'NASA video, then Pexels, then a NASA photo: each shot asks again when its pick is taken')
  assert.equal(w.sent.some((x) => x.u.startsWith('https://commons.wikimedia.org/')), true, 'Commons is searched (Railway copies what is used)')
  assert.equal(out[0].url, 'https://images-assets.nasa.gov/video/A/A~large.mp4', 'the NASA video file, opened once it was picked')
  assert.equal(new Set(out.map((r) => r.url)).size, 3, 'nothing used twice')
  assert.ok(out.every((r) => r.picture.startsWith('Drawn')))
  const vision = w.sent.filter((x) => x.u.endsWith('/vision'))
  assert.equal(vision.length, 5, 'one check a shot at once, then two again for the shots whose pick was already used')
  assert.ok(vision.every((x) => x.body.model === 'anthropic/claude-haiku-5.5' && x.body.image_urls.length >= 1))

  const none = await runDocumentaryFind({ shots, topic: 'Apollo 11', falKey: 'k', pexels, fetchImpl: world({ pick: 0 }).fetchImpl })
  assert.deepEqual(none.map((r) => [r.kind, r.url]), [['', ''], ['', ''], ['', '']], 'nothing fits: draw it')
  assert.ok(none.every((r) => r.picture))

  // A planner that fails still finds nothing wrong: the shot is drawn from its own words.
  const noPlan = await runDocumentaryFind({ shots: shots.slice(0, 1), falKey: 'k', pexels, fetchImpl: world({ plan: false }).fetchImpl })
  assert.deepEqual(noPlan.map((r) => [r.kind, r.picture]), [['', 'The rocket left the pad.']])
  await assert.rejects(runDocumentaryFind({ shots, falKey: '' }), /not configured/)
  assert.equal((await runDocumentaryFind({ shots: Array.from({ length: 20 }, (_, i) => ({ i, text: 'x' })), falKey: 'k', fetchImpl: world({ pick: 0 }).fetchImpl })).length, DOC_BATCH)
})

test('Documentary is offered after the seven new looks, cuts every 5 seconds, never animates, and is priced on footage being free', () => {
  assert.equal(DOCUMENTARY_STYLE, 'doc_footage')
  assert.equal(VISUAL_STYLES[7].id, 'doc_footage')
  assert.equal(VISUAL_STYLES[7].name, 'Documentary')
  assert.equal(usesFootage('doc_footage'), true)
  assert.equal(usesFootage('documentary'), false, 'the old drawn "Documentary photo" look is not this')
  assert.equal(visualStyleById('documentary').id, 'collage', 'old saved channels keep what they had')
  assert.equal(styleSample('doc_footage'), 'https://pub-491b074b69d84792b488d1a85c6e39eb.r2.dev/doc_footage.jpg')
  const scenes = planScenes({ text: Array(1650).fill('w').join(' '), duration: 600, mode: 'cinematic', style: 'doc_footage' })
  assert.equal(scenes.length, 120)
  assert.ok(scenes.every((s) => !s.animate && Math.abs(s.end - s.start - 5) < 0.01))
  // 80 for the minutes, and at most one shot in three drawn (40 pictures), at the plan's still-picture price.
  assert.equal(estimateVideoCredits({ seconds: 600, style: 'doc_footage', tier: 'plus' }).total, 80 + 40 * 2)
  assert.equal(estimateVideoCredits({ seconds: 600, style: 'doc_footage', tier: 'studio', mode: 'cinematic' }).total, 80 + 40 * 4)
  assert.equal(estimateVideoCredits({ seconds: 30, style: 'doc_footage' }).total, 1 + 2 * 4)
})

function docRun() {
  const words = Array.from({ length: 120 }, (_, i) => 'w' + i + (i % 10 === 9 ? '.' : ''))
  const run = newRun({ id: 'doc1', owner: 'u', settings: { topic: 'Apollo 11', durationId: 'long_180', durationSeconds: 180, aspect: '16:9', visual: { style: 'doc_footage', mode: 'cinematic' } } })
  Object.assign(run, { stage: 'scenes_plan', script: { title: 'T', full_script: words.join(' '), sections: [] }, media: { duration: 40 } })
  return run
}
function docIo({ fails = 0 } = {}) {
  const sent = []
  let n = 0
  return {
    sent, now: () => Date.now(), sleep: async () => {}, budgetMs: 5000,
    call: async (_, __, path, body) => {
      sent.push({ path, body })
      if (path === '/api/youtube/documentary') {
        if (fails-- > 0) throw Object.assign(new Error('busy'), { status: 502 })
        return { shots: body.shots.map((s) => (s.i % 3 === 0 ? { i: s.i, kind: 'clip', url: 'https://nasa/' + s.i + '.mp4', seconds: 8, credit: 'NASA' } : s.i % 3 === 1 ? { i: s.i, kind: 'photo', url: 'https://commons/' + s.i + '.jpg', credit: 'Wikimedia Commons' } : { i: s.i, kind: '', picture: 'Drawn ' + s.i })) }
      }
      if (path === '/api/generate/image') return { urls: [`https://out/${body.kind || 'image'}${n++}`] }
      return {}
    },
  }
}
const until = async (run, io, stage) => { for (let k = 0; k < 30 && run.stage !== stage && run.status === 'running'; k++) await advanceRun(run, io) }

test('a server documentary finds footage in batches, draws only the shots with none, animates nothing, then joins', async () => {
  const run = docRun()
  const io = docIo()
  await until(run, io, 'compose')
  assert.equal(run.stage, 'compose', run.error)
  const finds = io.sent.filter((x) => x.path === '/api/youtube/documentary')
  assert.equal(finds.length, Math.ceil(run.scenes.length / DOC_BATCH))
  assert.ok(finds.every((x) => x.body.shots.length <= DOC_BATCH && x.body.topic === 'Apollo 11'))
  assert.ok(finds[1].body.used.includes('https://nasa/0.mp4'), 'later batches know what is already used')
  const drawn = io.sent.filter((x) => x.path === '/api/generate/image')
  assert.equal(drawn.length, run.scenes.filter((s) => s.i % 3 === 2).length, 'only shots with no footage are drawn')
  assert.ok(drawn.every((x) => !x.body.kind && /Drawn \d+/.test(x.body.prompt) && !x.body.still_video), 'a 40-second video\'s pictures are not long-form stills')
  assert.ok(run.scenes.filter((s) => s.i % 3 === 0).every((s) => s.clip && s.clipSeconds === 8 && !s.image))
  assert.ok(run.scenes.every((s) => !s.animate))
})

test('when finding footage keeps failing, those shots are drawn instead', async () => {
  const run = docRun()
  const io = docIo({ fails: 3 })
  await until(run, io, 'compose')
  assert.equal(run.stage, 'compose', run.error)
  assert.ok(run.scenes.slice(0, DOC_BATCH).every((s) => s.image || s.clip), 'the first batch still has a picture for every shot')
  // Drawn, borrowed from a later shot's footage, or a neighbour's picture: never more drawn than the quote.
  const { drawCap } = await import('../lib/documentary.js')
  const drawn = run.scenes.filter((s) => !s.clip && !s.credit && !s.noDraw).length
  assert.ok(drawn > 0 && drawn <= drawCap(run.scenes.length, run.settings.durationSeconds), `${drawn} drawn`)
})

test('the documentary route is behind sign-in and the plan check, and only links pass through it', () => {
  const routes = fs.readFileSync('api/youtube/[...path].js', 'utf8')
  assert.ok(routes.indexOf("sub === 'documentary' && req.method") > routes.indexOf("if (!plan.ok && sub !== 'status')"))
  assert.match(routes, /subpath: 'faceless\/broll\/search'/)
  const preview = fs.readFileSync('scripts/local-preview.mjs', 'utf8')
  assert.match(preview, /\|documentary\)\$\//)
})

test('Openverse gives public-domain and CC0 photos only, never from Wikimedia (fal can\'t open those)', async () => {
  const { openverseCandidates, openverseSearchUrl } = await import('../lib/archive-search.js')
  assert.match(openverseSearchUrl('titanic'), /license=cc0%2Cpdm/)
  const r = (over) => ({ url: 'https://live.staticflickr.com/1/a_b.jpg', license: 'pdm', title: 'Ship', width: 1024, height: 700, source: 'flickr', ...over })
  const out = openverseCandidates({ results: [r({}), r({ url: 'https://upload.wikimedia.org/x.jpg' }), r({ license: 'by' }), r({ width: 400, height: 300 }), r({ url: 'http://live.staticflickr.com/2/c.jpg', license: 'cc0' })] })
  assert.deepEqual(out.map((c) => c.url), ['https://live.staticflickr.com/1/a_b.jpg', 'https://live.staticflickr.com/2/c.jpg'])
  assert.ok(out.every((c) => c.kind === 'photo' && c.thumb === c.url && c.source === 'openverse'))
})

test('Internet Archive films come only from its public-domain collections, each as a few moments past the title cards', async () => {
  const { archiveOrgCandidates, archiveOrgSearchUrl, ARCHIVE_COLLECTIONS } = await import('../lib/archive-search.js')
  assert.deepEqual(ARCHIVE_COLLECTIONS, ['prelinger', 'universal_newsreels', 'FedFlix', 'usgovfilms'])
  assert.match(new URL(archiveOrgSearchUrl('Titanic')).searchParams.get('q'), /collection:\(prelinger OR universal_newsreels OR FedFlix OR usgovfilms\)/)
  const thumbs = [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((t) => ({ name: `Film.thumbs/Film_${String(t).padStart(6, '0')}.jpg`, format: 'Thumbnail' }))
  const meta = (collection) => ({ metadata: { identifier: 'Film', title: 'Old Film', year: '1950', collection }, files: [{ name: 'Film.ogv', format: 'Ogg Video', length: '53' }, { name: 'Film.mp4', format: 'h.264', length: '53.4' }, ...thumbs] })
  const out = archiveOrgCandidates(meta(['prelinger', 'stock_footage']))
  assert.equal(out.length, 3)
  assert.ok(out.every((c) => c.url === 'https://archive.org/download/Film/Film.mp4' && c.kind === 'video'))
  assert.ok(out.every((c) => c.start >= 8 && c.start <= 47), 'no title cards, and room for a shot')
  assert.ok(out.every((c) => c.thumb.endsWith(`Film_${String(c.start).padStart(6, '0')}.jpg`)), 'the frame checked is the moment shown')
  assert.ok(out.every((c) => Math.abs(c.duration - (53.4 - c.start)) < 0.01))
  assert.deepEqual(archiveOrgCandidates(meta(['opensource_movies'])), [], 'an uploader\'s own "public domain" label is not trusted')
})

test('a clip from a long film starts where the vision check looked, and is cut before it is resized', async () => {
  const { planJoin } = await import('../lib/scene-join.js')
  const { joinToolInput } = await import('../lib/scene-agent.js')
  const one = planJoin([{ i: 0, start: 0, end: 5, clip: 'https://archive.org/download/Film/Film.mp4', clipStart: 30, clipSeconds: 23 }])
  const trim = one.tasks.find((t) => t.op === 'trim')
  assert.deepEqual([trim.input.url, trim.input.start], ['https://archive.org/download/Film/Film.mp4', 30])
  assert.equal(one.tasks.find((t) => t.op === 'fit').from[0], one.tasks.indexOf(trim), 'cut first, then resize')
  assert.equal(one.pieces[0].url, undefined, 'never the whole film straight to the render')
  const input = joinToolInput('trim', { url: 'https://a/b.mp4', start: 30, frames: 120 })
  assert.deepEqual([input.start_time, input.end_time], [30, 35])
  assert.equal(joinToolInput('trim', { url: 'https://a/b.mp4', frames: 120 }).start_time, 0)
  // A NASA or Pexels clip starts at its beginning, as before.
  assert.equal(planJoin([{ i: 0, start: 0, end: 5, clip: 'https://p/1.mp4', clipSeconds: 12 }]).pieces[0].url, 'https://p/1.mp4')
})

test('a film copy too blurry for 1080p (240p) is not offered', async () => {
  const c = { source: 'archive.org', kind: 'video', url: 'https://a/1.mp4', thumb: 'https://a/1.jpg', duration: 30, height: 240 }
  assert.deepEqual(shortlist([c, { ...c, url: 'https://a/2.mp4', thumb: 'https://a/2.jpg', height: 480 }]).map((x) => x.height), [480])
})

test('DVIDS and Pixabay switch on with their keys, and the DVIDS key never leaves the server', async () => {
  const a = await import('../lib/archive-search.js')
  const DV = { results: [
    { id: 'video:123', type: 'video', title: 'Carrier launch', thumbnail: 'http://d1/t.jpg', duration: 40, date_published: '2019-05-01T00:00:00Z' },
    { id: 'image:9', type: 'image', title: 'Troops land', thumbnail: { url: 'https://d1/i.jpg' }, width: 4080, height: 2720 },
    { id: 'news:1', type: 'news', title: 'x', thumbnail: 'https://d1/n.jpg' },
  ] }
  const dv = a.dvidsCandidates(DV)
  assert.deepEqual(dv.map((c) => [c.kind, c.files, c.url]), [['video', 'dvids:video:123', ''], ['photo', 'dvids:image:9', '']])
  assert.ok(dv.every((c) => !JSON.stringify(c).includes('api_key')))
  assert.deepEqual(a.dvidsFile({ results: { files: [{ src: 'http://d/4k.mp4', type: 'video/mp4', height: 2160 }, { src: 'http://d/hd.mp4', type: 'video/mp4', height: 1080 }, { src: 'http://d/sd.mp4', type: 'video/mp4', height: 360 }] } }), { url: 'https://d/hd.mp4', height: 1080 })
  assert.deepEqual(a.dvidsFile({ results: { image: 'http://d/full.jpg', dimensions: { width: '4080', height: '2720' } } }), { url: 'https://d/full.jpg', height: 2720 })

  const PX = { hits: [{ id: 1, tags: 'ocean, waves', duration: 14, user: 'Ann', videos: { large: { url: 'https://cdn.pixabay.com/l.mp4', width: 1920, height: 1080, thumbnail: 'https://cdn.pixabay.com/l.jpg' }, medium: { url: 'https://cdn.pixabay.com/m.mp4', width: 1280, height: 720, thumbnail: 'https://cdn.pixabay.com/m.jpg' } } }, { id: 2, videos: {} }] }
  assert.deepEqual(a.pixabayCandidates(PX).map((c) => [c.url, c.thumb, c.credit]), [['https://cdn.pixabay.com/l.mp4', 'https://cdn.pixabay.com/m.jpg', 'Pixabay / Ann']])

  // Without keys nothing is asked; with them, both are searched, and a DVIDS asset is opened with the key.
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(String(url))
    const json = (x) => ({ ok: true, status: 200, json: async () => x })
    if (String(url).startsWith('https://api.dvidshub.net/search')) return json(DV)
    if (String(url).startsWith('https://api.dvidshub.net/asset')) return json({ results: { files: [{ src: 'https://d/hd.mp4', type: 'video/mp4', height: 720 }] } })
    if (String(url).startsWith('https://pixabay.com/api/videos/')) return json(PX)
    return { ok: false, status: 404, json: async () => ({}) }
  }
  await a.searchFootage({ archive: 'aircraft carrier', stock: 'ocean', fetchImpl, env: {} })
  assert.equal(calls.some((u) => /dvidshub|pixabay/.test(u)), false)
  const found = await a.searchFootage({ archive: 'aircraft carrier', stock: 'ocean', fetchImpl, env: { DVIDS_API_KEY: 'dk', PIXABAY_API_KEY: 'pk' } })
  assert.deepEqual([...new Set(found.map((c) => c.source))].sort(), ['dvids', 'pixabay'])
  const opened = await a.withVideoFile(found.find((c) => c.source === 'dvids' && c.kind === 'video'), fetchImpl, { DVIDS_API_KEY: 'dk' })
  assert.equal(opened.url, 'https://d/hd.mp4')
  assert.match(calls.find((u) => u.includes('/asset')), /api_key=dk/)
  assert.equal(await a.withVideoFile({ ...opened, url: '' }, fetchImpl, {}), null, 'no key, no asset')
})

test('the shortlist takes turns between sources and shows a picture once, so one busy source can\'t crowd out the rest', () => {
  const c = (source, n, over = {}) => ({ source, kind: 'photo', url: source + n, thumb: 't' + source + n, title: source + ' ' + n, ...over })
  const many = [...Array.from({ length: 10 }, (_, n) => c('openverse', n)), c('openverse', 99, { title: 'openverse 1' }), c('dvids', 1), c('dvids', 2), c('nasa', 1)]
  const list = shortlist(many)
  assert.equal(list.length, 8)
  assert.deepEqual(list.slice(0, 3).map((x) => x.source), ['dvids', 'nasa', 'openverse'])
  assert.ok(list.some((x) => x.url === 'dvids2'))
  assert.equal(list.filter((x) => x.title === 'openverse 1').length, 1)
})

test('a documentary joins its stills frame by frame and then crops them, never with compose', async () => {
  const { planJoin } = await import('../lib/scene-join.js')
  const scenes = Array.from({ length: 6 }, (_, i) => ({ i, start: i * 5, end: i * 5 + 5, image: 'https://x/' + i + '.jpg' }))
  const doc = planJoin(scenes, { viaFrames: true })
  assert.equal(doc.tasks.some((t) => t.op === 'stills'), false)
  const frames = doc.tasks.find((t) => t.op === 'frames')
  assert.equal(frames.input.images.length, 6)
  assert.equal(frames.input.images.reduce((n, x) => n + x.frames, 0), 30 * 24 + 12, 'every frame of the 30 seconds, plus the tail')
  assert.equal(doc.tasks.find((t) => t.op === 'fit').from[0], doc.tasks.indexOf(frames))
  assert.ok(planJoin(scenes).tasks.some((t) => t.op === 'stills'), 'drawn videos join as before')
  for (const f of ['lib/video-run.js', 'dashboard/index.html']) assert.match(fs.readFileSync(f, 'utf8'), /viaFrames: usesFootage\(/, f)
})

test('a documentary is wide and 3 minutes or more, or a vertical Short of 90 seconds at most, on the server and in the app', async () => {
  const { documentaryFormat } = await import('../lib/documentary.js')
  const f = (aspect, durationId, style = 'doc_footage') => documentaryFormat({ style, aspect, durationId })
  assert.deepEqual(f('9:16', 'shorts_30'), { aspect: '9:16', durationId: 'shorts_30' }, 'a vertical Short is kept')
  assert.deepEqual(f('9:16', 'shorts_90'), { aspect: '9:16', durationId: 'shorts_90' })
  assert.deepEqual(f('9:16', 'long_600'), { aspect: '9:16', durationId: 'shorts_60' }, 'vertical is 90 seconds at most')
  assert.deepEqual(f('16:9', 'shorts_30'), { aspect: '16:9', durationId: 'long_180' }, 'wide is 3 minutes or more')
  assert.deepEqual(f('16:9', 'long_600'), { aspect: '16:9', durationId: 'long_600' })
  assert.deepEqual(f('1:1', 'long_600'), { aspect: '16:9', durationId: 'long_600' }, 'any other shape is wide')
  assert.deepEqual(f('9:16', 'shorts_30', 'comic'), { aspect: '9:16', durationId: 'shorts_30' }, 'other styles untouched')
  // Picking a length moves the shape first, so the picked length is kept either way.
  const { aspectForLength } = await import('../lib/entitlements.js')
  assert.deepEqual(f(aspectForLength('long_180', 'shorts_45', '16:9'), 'shorts_45'), { aspect: '9:16', durationId: 'shorts_45' })
  assert.deepEqual(f(aspectForLength('shorts_45', 'long_600', '9:16'), 'long_600'), { aspect: '16:9', durationId: 'long_600' })
  const run = (aspect, durationId, durationSeconds, style = 'doc_footage') => newRun({ id: 'r', settings: { topic: 'x', aspect, durationId, durationSeconds, visual: { style } } }).settings
  let s = run('9:16', 'shorts_45', 45)
  assert.deepEqual([s.aspect, s.durationId, s.durationSeconds], ['9:16', 'shorts_45', 45])
  s = run('9:16', 'long_600', 600)
  assert.deepEqual([s.aspect, s.durationId, s.durationSeconds], ['9:16', 'shorts_60', 60])
  s = run('16:9', 'shorts_45', 45)
  assert.deepEqual([s.aspect, s.durationId, s.durationSeconds], ['16:9', 'long_180', 180])
  assert.match(fs.readFileSync('lib/channel-creator.js', 'utf8'), /row\('data-cc-aspect', '9:16', c\.aspect === '9:16', '9:16', isDocumentary\(c\.style\) \? 'Tall, for Shorts up to 90 seconds'/)
  assert.match(fs.readFileSync('dashboard/index.html', 'utf8'), /fvDocumentaryFormat\(\) \/\/ before the credits are held/)
})

test('a shot about places or a journey is drawn as a map with only the planner\'s place names', async () => {
  const { mapImagePrompt, mapSceneText, mapFromSceneText } = await import('../lib/documentary.js')
  const plan = parseFootagePlan(JSON.stringify({ shots: [
    { i: 0, archive: 'dust bowl', stock: 'dust storm', picture: 'A farm', map: { what: 'The Great Plains, a route from Oklahoma west to California', labels: ['Oklahoma', 'California', '<b>Route 66</b>', 'x'.repeat(80)] } },
    { i: 1, archive: 'a', stock: 'b', picture: 'c', map: null },
  ] }), new Set([0, 1]))
  assert.deepEqual(plan[0].map.labels, ['Oklahoma', 'California', 'bRoute 66b', 'x'.repeat(40)])
  assert.equal(plan[1].map, undefined)
  const text = mapSceneText(plan[0].map)
  assert.deepEqual(mapFromSceneText(text), plan[0].map, 'kept on the scene as text, read back the same')
  const p = mapImagePrompt({ ...plan[0].map, aspect: '16:9' })
  assert.match(p, /"Oklahoma", "California"/)
  assert.match(p, /No title, legend/)
  assert.match(p, /Wide 16:9/)
  assert.match(mapImagePrompt({ what: 'Europe' }), /No words or labels on the map/)
})

test('the search keeps other good finds per shot, draws at most one map a batch, and asks nothing for it', async () => {
  const sent = []
  const fetchImpl = async (url, o = {}) => {
    const u = String(url)
    const body = o.body ? JSON.parse(o.body) : {}
    sent.push({ u, body })
    const json = (x) => ({ ok: true, status: 200, json: async () => x })
    if (o.method === 'HEAD') return { ok: true, status: 200 }
    if (u === 'https://fal.run/fal-ai/any-llm') {
      const ids = [...body.prompt.matchAll(/^(\d+): /gm)].map((m) => Number(m[1]))
      return json({ output: JSON.stringify({ shots: ids.map((i) => ({ i, archive: 'apollo', stock: 'rocket', picture: 'Drawn ' + i, map: i < 2 ? { what: 'Florida to the Moon', labels: ['Florida'] } : null })) }) })
    }
    if (u.endsWith('/vision')) return json({ output: '{"pick": 1}' })
    if (u.startsWith('https://images-api.nasa.gov/search')) return json({ collection: { items: Array.from({ length: 6 }, (_, k) => ({ data: [{ media_type: 'image', title: 'Photo ' + k }], links: [{ href: `https://images-assets.nasa.gov/image/P${k}/P${k}~thumb.jpg`, render: 'image' }] })) } })
    return { ok: false, status: 404, json: async () => ({}) }
  }
  const out = await runDocumentaryFind({ shots: [0, 1, 2].map((i) => ({ i, text: 'Launch', seconds: 5 })), falKey: 'k', fetchImpl })
  assert.equal(out[0].map, true)
  assert.match(out[0].picture, /^Florida to the Moon \| Florida$/)
  assert.equal(out[1].map, undefined, 'only one map in a batch: the second is searched')
  assert.equal(out[1].kind, 'photo')
  assert.ok(out[1].alts.length >= 3 && out[1].alts.length <= 5)
  assert.ok(out[1].alts.every((a) => a.thumb && a.kind === 'photo' && !out.some((r) => r.url === a.url)), 'never the picked ones')
  assert.equal(sent.filter((x) => x.u.endsWith('/vision')).length, 3, 'none for the map shot: one each for the other two, and one again for the shot whose pick was taken')
})

test('a swapped-in clip is only ever opened from NASA or DVIDS, and the sources line credits what was used', async () => {
  const { resolveAlt, footageCredits, creditName } = await import('../lib/documentary.js')
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => ['http://images-assets.nasa.gov/video/A/A~large.mp4'] })
  assert.equal(await resolveAlt({ source: 'nasa', kind: 'clip', files: 'https://images-assets.nasa.gov/video/A/collection.json' }, { fetchImpl }), 'https://images-assets.nasa.gov/video/A/A~large.mp4')
  for (const bad of [{ source: 'nasa', files: 'https://evil.example/collection.json' }, { source: 'dvids', files: 'https://api.dvidshub.net/x' }, { source: 'pexels', files: 'x' }, null]) {
    assert.equal(await resolveAlt(bad, { fetchImpl: () => assert.fail('nothing fetched') }), '')
  }
  assert.deepEqual(['flickr', 'smithsonian_american_history', 'Pexels / Ann', 'archive.org', 'Internet Archive'].map(creditName), ['Flickr', 'Smithsonian', 'Pexels', 'Internet Archive', 'Internet Archive'])
  const line = footageCredits([{ credit: 'NASA' }, { credit: 'NASA' }, { credit: 'Internet Archive' }, { credit: 'Pexels / Ann' }, { credit: 'DVIDS' }, {}])
  assert.match(line, /^Sources:\nArchive footage and photos \(public domain\): NASA, Internet Archive, DVIDS\.\nStock footage: Pexels\./)
  assert.match(line, /does not imply or constitute DoD endorsement/)
  assert.match(line, /NASA's media guidelines/)
  assert.equal(footageCredits([{ prompt: 'drawn' }]), '')
})

test('the server keeps each shot\'s other finds and map, draws maps as maps, and gives the sources line', async () => {
  const { publicRun } = await import('../lib/video-run.js')
  const run = docRun()
  const io = docIo()
  const call = io.call
  io.call = async (a, b, path, body) => {
    const out = await call(a, b, path, body)
    if (path === '/api/youtube/documentary') out.shots.forEach((r) => { r.alts = [{ source: 'nasa', kind: 'photo', url: 'https://alt/' + r.i, thumb: 'https://alt/t' + r.i, credit: 'NASA' }]; if (r.i === 2) { r.map = true; r.picture = 'The Atlantic | Florida' } })
    return out
  }
  await until(run, io, 'compose')
  assert.equal(run.stage, 'compose', run.error)
  assert.ok(run.scenes.every((s) => s.alts?.length === 1))
  assert.equal(run.scenes[2].map, true)
  const mapDraw = io.sent.find((x) => x.path === '/api/generate/image' && /documentary map/.test(x.body.prompt))
  assert.ok(mapDraw && /"Florida"/.test(mapDraw.body.prompt))
  assert.match(publicRun(run).credits, /NASA, Wikimedia Commons|NASA/)
})

test('the editor shows other finds to swap in, and swapping keeps the old shot to swap back', () => {
  const chat = fs.readFileSync('lib/agents-chat.js', 'utf8')
  assert.match(chat, /data-ed-alt="\$\{k\}"/)
  assert.match(chat, /window\.fvSwapScene\(sc\.i, Number\(b\.dataset\.edAlt\)\)/)
  const dash = fs.readFileSync('dashboard/index.html', 'utf8')
  const swap = dash.slice(dash.indexOf('window.fvSwapScene ='), dash.indexOf('// Camera-only moves for a still'))
  assert.match(swap, /findFootage\(\{ resolve: alt \}\)/)
  assert.match(swap, /title: 'The shot it had before'/)
  assert.doesNotMatch(swap, /api\.generate/, 'swapping never draws or charges')
  assert.match(dash, /const credits = fvFootageCredits\(\)/)
})

test('the plan cards say how many 10-minute documentaries each plan makes, as they are really charged', async () => {
  const { planView, documentaries, FEATURE_ROWS } = await import('../lib/pricing.js')
  const { ENTITLEMENTS } = await import('../lib/entitlements.js')
  for (const t of ['plus', 'pro', 'studio', 'agency']) {
    assert.equal(documentaries(t), Math.floor(ENTITLEMENTS[t].studio_credits_per_month / estimateVideoCredits({ seconds: 600, style: 'doc_footage', tier: t }).total), t)
    assert.equal(planView(t).documentaries, documentaries(t), 'what the cards show')
  }
  assert.deepEqual(['plus', 'pro', 'studio', 'agency'].map(documentaries), [3, 6, 16, 32])
  assert.equal(FEATURE_ROWS.find((r) => r.label === 'Or documentaries from real footage').pro, 'about 6 (10 min)')
  assert.match(fs.readFileSync('lib/pricing-ui.js', 'utf8'), /documentar\$\{plan\.documentaries === 1 \? 'y' : 'ies'\}<small>10 minutes each, real footage/)
})

test('Documentary is a fifth channel type: picking it skips the style step and animation', async () => {
  const cc = fs.readFileSync('lib/channel-creator.js', 'utf8')
  assert.match(cc, /\{ id: 'documentary', name: 'Documentary', idea: '[^']+', tile: 'hero-documentary' \}/)
  assert.doesNotMatch(cc, /data-cc-kind/, 'no separate switch')
  assert.match(cc, /setKind\(id === 'documentary' \? 'doc' : 'ai'\)/)
  assert.match(cc, /c\.kind === 'doc' \? CREATOR_STEPS\.filter\(\(x\) => x\.id !== 'style'\)/)
  assert.match(cc, /\.\.\.\(c\.kind === 'doc' \? \[\] : \['mode'\]\)/)
  assert.match(cc, /\.filter\(\(x\) => !isDocumentary\(x\.id\)\)/, 'not one of the drawn styles')
  assert.match(cc, /kind: isDocumentary\(ch\.visualStyle\) \? 'doc' : 'ai'/, 'a channel remembers its kind')
  assert.doesNotMatch(cc, /CREATOR_STEPS\[i [+-] 1\]/)
  // Phones: the app's carousel has five cards; the landing page keeps its four.
  const { cardPlace, phoneCardsHtml, PHONE_CATS } = await import('../lib/phone-hero.js')
  const five = ['history', 'education', 'kids', 'storytelling', 'documentary']
  assert.deepEqual(five.map((id) => cardPlace(id, 'history', five)), ['c', 'r', 'h', 'h', 'l'])
  assert.deepEqual(five.map((id) => cardPlace(id, 'documentary', five)), ['r', 'h', 'h', 'l', 'c'])
  assert.deepEqual(PHONE_CATS.map((c) => cardPlace(c.id, 'history')), ['c', 'r', 'h', 'h', 'l'], 'five, Documentary on the left')
  const html = phoneCardsHtml('documentary', [...PHONE_CATS, { id: 'documentary', name: 'Documentary', note: 'x', poster: 'https://p/d.jpg', video: 'https://p/d.mp4' }])
  assert.match(html, /data-ph-card="documentary" data-p="c"[^>]*><video[^>]*poster="https:\/\/p\/d\.jpg" data-ph-src="https:\/\/p\/d\.mp4"/)
})

test('a picked file must really download: NASA falls back to another size, and a broken pick is replaced', async () => {
  const { withVideoFile } = await import('../lib/archive-search.js')
  const head = (okUrls) => async (url, o = {}) => ({ ok: okUrls.some((x) => String(url).endsWith(x)), status: okUrls.some((x) => String(url).endsWith(x)) ? 200 : 404 })
  const photo = { source: 'nasa', kind: 'photo', url: 'https://images-assets.nasa.gov/image/A/A~large.jpg', thumb: 't' }
  assert.equal((await withVideoFile(photo, head(['~medium.jpg']))).url, 'https://images-assets.nasa.gov/image/A/A~medium.jpg', 'no large copy: the medium one')
  assert.equal(await withVideoFile(photo, head([])), null, 'no size at all: not used')
})

test('before joining, a footage file that no longer downloads gets the shot\'s next find, or a nearby picture', async () => {
  const { repairFootage } = await import('../lib/documentary.js')
  const { fillSceneGaps } = await import('../lib/visual-styles.js')
  const scenes = [
    { i: 0, start: 0, end: 5, image: 'https://ok/0.jpg', credit: 'NASA' },
    { i: 1, start: 5, end: 10, image: 'https://gone/1.jpg', credit: 'NASA', alts: [{ kind: 'photo', url: 'https://gone/x.jpg' }, { kind: 'clip', url: 'https://ok/clip.mp4', seconds: 20, start: 30, thumb: 'https://ok/t.jpg', credit: 'Internet Archive' }] },
    { i: 2, start: 10, end: 15, clip: 'https://gone/2.mp4', credit: 'Pexels', alts: [] },
    { i: 3, start: 15, end: 20, image: 'https://drawn/3.jpg' },
  ]
  const fixed = await repairFootage(scenes, ['https://gone/1.jpg', 'https://gone/2.mp4'], { ok: async (u) => u.startsWith('https://ok/'), fill: fillSceneGaps })
  assert.equal(fixed, 2)
  assert.deepEqual([scenes[1].clip, scenes[1].clipStart, scenes[1].image, scenes[1].credit], ['https://ok/clip.mp4', 30, '', 'Internet Archive'])
  assert.equal(scenes[1].alts.length, 1, 'the one used is gone from the list')
  assert.ok(!scenes[2].clip && !scenes[2].credit && /^https:\/\/(ok|drawn)\//.test(scenes[2].image), 'no working find: a nearby picture')
  assert.equal(await repairFootage(scenes, []), 0)
})

test('the server checks a documentary\'s files once before joining, and Try again rejoins kept scenes after a reload', async () => {
  const run = docRun()
  const io = docIo()
  const call = io.call
  let checks = 0
  io.call = async (a, b, path, body) => {
    if (path === '/api/youtube/documentary' && body.check) { checks++; return { bad: body.check.filter((u) => u === 'https://nasa/0.mp4') } }
    return call(a, b, path, body)
  }
  await until(run, io, 'render')
  assert.ok(checks >= 1)
  assert.ok(!run.scenes[0].clip || run.scenes[0].clip !== 'https://nasa/0.mp4', 'the broken clip was replaced')
  const dash = fs.readFileSync('dashboard/index.html', 'utf8')
  assert.match(dash, /fvState\.joinPending = \{ job: fvState\.media, epoch: fvState\.runEpoch \|\| 0 \}\n    return fvRetryJoin\(\)/)
  assert.match(dash, /try \{ await fvRepairFootage\(fvState\.sceneProject\) \} catch \(_\) \{\}/)
})

test('a narration stuck on the same step for 8 minutes stops with Try again, and Try again records it afresh', async () => {
  const { NARRATION_STALL_MS, NARRATION_STALLED } = await import('../lib/video-run.js')
  assert.equal(NARRATION_STALL_MS, 8 * 60 * 1000)
  const run = newRun({ id: 'n', owner: 'u', settings: { topic: 'x', durationId: 'long_180', durationSeconds: 180, aspect: '16:9', visual: { style: 'doc_footage' } } })
  Object.assign(run, { stage: 'media', script: { title: 'T', full_script: 'word '.repeat(400), sections: [{ heading: 'a', text: 'word '.repeat(400) }] }, payload: { target_words: 400 } })
  let t = 0
  const io = {
    now: () => t, sleep: async (ms) => { t += ms }, budgetMs: 60000,
    call: async (_, __, path) => (path.includes('/api/faceless/media/') ? { status: 'processing', step: 'Generating voiceover…', progress: 10 } : { jobId: 'j1' }),
  }
  for (let k = 0; k < 20 && run.status === 'running'; k++) await advanceRun(run, io)
  assert.equal(run.status, 'error')
  assert.equal(run.error, NARRATION_STALLED)
  assert.ok(t < 45 * 60 * 1000, 'well before the 45-minute limit')
  const dash = fs.readFileSync('dashboard/index.html', 'utf8')
  assert.match(dash, /else if \(Date\.now\(\) - seen\.at > 8 \* 60 \* 1000\) \{\n\s+fvStopMediaPoll\(\)\n\s+fvState\.mediaWaitCancel = null\n\s+fvForgetPartJob\(jobId\)/)
})

test('a documentary channel shows Real footage, never Still or Animated', () => {
  assert.match(fs.readFileSync('lib/brand-studio.js', 'utf8'), /usesFootage\(p\.visualStyle\)\n\s+\/\/[^\n]*\n\s+\? `<div><i>\$\{ICO\.video\}<\/i><span><b>Real footage<\/b>/)
  assert.match(fs.readFileSync('lib/agents-chat.js', 'utf8'), /usesFootage\(st\?\.visual\?\.style\) \? `<span class="ag-hero-ctl is-fixed"[^`]*Real footage<\/span>`/)
})

test('a vertical documentary can use wide archive film (cropped), a wide one never a tall clip', async () => {
  const { shortlist, pickPrompt } = await import('../lib/documentary.js')
  const wide = { kind: 'video', source: 'archive.org', thumb: 't1', url: 'u1', width: 640, height: 480, duration: 60 }
  const tall = { kind: 'video', source: 'pexels', thumb: 't2', url: 'u2', width: 1080, height: 1920, duration: 60 }
  assert.deepEqual(shortlist([wide, tall], { aspect: '9:16' }).map((c) => c.url).sort(), ['u1', 'u2'])
  assert.deepEqual(shortlist([wide, tall], { aspect: '16:9' }).map((c) => c.url), ['u1'])
  assert.match(pickPrompt({ text: 'x', candidates: [wide], aspect: '9:16' }), /middle third/)
  assert.doesNotMatch(pickPrompt({ text: 'x', candidates: [wide] }), /middle third/)
})

test('an agent run lengthens a short narration; only "Continue with shorter script" keeps it short', () => {
  const html = fs.readFileSync('dashboard/index.html', 'utf8')
  assert.match(html, /window\.fvContinueToMedia = \(allowShort, keepShort\) =>/)
  assert.match(html, /if \(keepShort\) fvState\.allowShortScript = true/)
  assert.doesNotMatch(html, /if \(allowShort\) fvState\.allowShortScript = true/)
  assert.doesNotMatch(html, /fvScriptIsShort\(fvState\.script, picked\.seconds\)\) \{\s*fvState\.allowShortScript = true/)
  assert.match(html, /onclick="fvContinueToMedia\(true, true\)">Continue with shorter script/)
})

test('a documentary draws at most a third of its shots: the rest borrow real footage, never drawn over the cap', async () => {
  const { capDrawn, drawCap, maxDrawn } = await import('../lib/documentary.js')
  assert.equal(maxDrawn(120), 40)
  assert.equal(drawCap(120, 600), 40)
  assert.equal(drawCap(130, 600), 40, 'a narration that runs long cannot draw more than the quote')
  assert.equal(drawCap(12, 0), 4)
  // 12 shots, 4 with footage, one map, one kept find on shot 1.
  const shots = [...Array(12)].map((_, i) => ({ i, url: i % 3 === 0 ? 'real' + i : '', kind: 'photo', map: i === 4, alts: i === 1 ? [{ kind: 'photo', url: 'alt1', thumb: 't1', fit: true }] : i === 7 ? [{ kind: 'photo', url: 'junk', thumb: 'tj' }] : [] }))
  const out = capDrawn(shots, 3)
  const borrowed = Object.keys(out.borrow).map(Number)
  const drawn = shots.filter((s) => !s.url && !borrowed.includes(s.i) && !out.skip.includes(s.i)).map((s) => s.i)
  assert.equal(drawn.length, 3, 'exactly the cap is drawn')
  assert.ok(drawn.includes(4), 'the map is drawn first')
  assert.equal(out.borrow[1].url, 'alt1', 'a kept find nearby is used first')
  assert.ok(!Object.values(out.borrow).some((b) => b.url === 'junk'), 'a find the picker didn\'t vouch for is never borrowed')
  // The same photo uploaded again under another link (same title) is not borrowed as if it were new.
  const twin = capDrawn([{ i: 0, url: 'a.jpg', title: 'Britannic launch, 1914' }, { i: 1, url: '', alts: [{ kind: 'photo', url: 'b.jpg', title: 'Britannic Launch 1914', fit: true }, { kind: 'photo', url: 'c.jpg', title: 'Britannic in Mudros', fit: true }] }, { i: 2, url: '' }], 0)
  assert.equal(twin.borrow[1].url, 'c.jpg')
  for (const i of borrowed.filter((i) => out.borrow[i].repeat)) {
    const from = shots.find((s) => s.url === out.borrow[i].url).i
    assert.ok(Math.abs(from - i) >= 3, 'a repeated picture is at least three shots away')
  }
  const shown = new Map()
  for (const u of [...shots.map((s) => s.url), ...Object.values(out.borrow).map((b) => b.url)].filter(Boolean)) shown.set(u, (shown.get(u) || 0) + 1)
  assert.ok([...shown.values()].every((n) => n <= 2), 'no real picture is shown more than twice')
  // Under the cap nothing changes; with no real footage at all the extra shots are left to show a neighbour.
  assert.deepEqual(capDrawn(shots.slice(0, 3), 3), { borrow: {}, skip: [] })
  const none = capDrawn([...Array(8)].map((_, i) => ({ i, url: '' })), 2)
  assert.equal(none.skip.length, 6)
})

test('a documentary is quoted with the most it can cost, for the plan, and the app keeps to it', async () => {
  const { documentaryQuote } = await import('../lib/setup-costs.js')
  const q = documentaryQuote({ seconds: 600, tier: 'plus' })
  assert.deepEqual([q.total, q.minutes, q.drawn, q.pictures], [160, 80, 40, 80])
  assert.match(q.line, /^At most 160 credits: 80 for the narration and up to 40 AI pictures \(80\)\. Real footage is free/)
  assert.equal(documentaryQuote({ seconds: 600, tier: 'studio' }).total, 240)
  const cc = fs.readFileSync('lib/channel-creator.js', 'utf8')
  assert.match(cc, /if \(isDocumentary\(c\.style\)\) return documentaryQuote\(/)
  assert.match(fs.readFileSync('lib/brand-studio.js', 'utf8'), /Generate episode · \$\{usesFootage\(p\.visualStyle\) \? 'up to ' : ''\}/)
  const html = fs.readFileSync('dashboard/index.html', 'utf8')
  assert.match(html, /capDrawn\(scenes\.map\(/)
  assert.match(html, /if \(noDraw\.has\(sc\.i\)\) return ''/)
  assert.match(html, /window\.fvTier = fvTier/)
  const run = fs.readFileSync('lib/video-run.js', 'utf8')
  assert.match(run, /capDrawn\(run\.scenes\.map\(/)
  assert.match(run, /run\.scenes\.filter\(\(s\) => !s\.clip && !s\.noDraw\)/)
})

test('before drawing, a shot gets a looser look at its finds and at the documentary\'s main subject', async () => {
  const { pickPrompt, planSubject, footagePlanPrompt } = await import('../lib/documentary.js')
  assert.match(footagePlanPrompt({ shots: [{ i: 0, text: 'x' }], topic: 't' }), /"subject":/)
  assert.equal(planSubject('{"subject":"HMHS Britannic","shots":[]}'), 'HMHS Britannic')
  assert.equal(planSubject('nothing'), '')
  const c = [{ kind: 'photo', source: 'nasa', thumb: 'x' }]
  assert.match(pickPrompt({ text: 'x', candidates: c, loose: true }), /same ship, person, place, event or era/)
  assert.match(pickPrompt({ text: 'x', candidates: c, loose: true }), /Modern people, clothes, cars, buildings or ships are wrong/)
  assert.doesNotMatch(pickPrompt({ text: 'x', candidates: c }), /another time/)
  const src = fs.readFileSync('lib/documentary.js', 'utf8')
  assert.match(src, /if \(!n && options\.length\) \{ n = await pick\(s, options, true\)/)
  assert.match(src, /searchFootage\(\{ archive: subject, pexels, fetchImpl \}\)/)
})

test('the picker also names the other finds that belong in the documentary', async () => {
  const { parseAlso, altOf, pickPrompt } = await import('../lib/documentary.js')
  assert.deepEqual(parseAlso('{"pick": 2, "also": [1, 3, 3, 9, "x"]}', 4), [1, 3])
  assert.deepEqual(parseAlso('{"pick": 2}', 4), [])
  assert.equal(parsePick('{"pick": 2, "also": [1, 3]}', 4), 2)
  assert.equal(altOf({ kind: 'photo', fit: true }).fit, true)
  assert.equal('fit' in altOf({ kind: 'photo' }), false)
  assert.match(pickPrompt({ text: 'x', candidates: [{ kind: 'photo', source: 'nasa' }] }), /"also": \[numbers of the other pictures/)
})

test('Commons: the picker sees an inline copy, the picked picture is copied by Railway, and kept ones only when used', async () => {
  const { isCommonsFile, commonsSized } = await import('../lib/archive-search.js')
  const { altOf, resolveAlt, capDrawn } = await import('../lib/documentary.js')
  const file = 'https://upload.wikimedia.org/wikipedia/commons/5/54/HMHS_Britannic_at_Moudros%2C_October_1916.jpg'
  assert.ok(isCommonsFile(file))
  assert.ok(isCommonsFile('https://thumb.wikimedia.org/wikipedia/commons/thumb/4/48/HMHS_Britannic.jpg/1280px-HMHS_Britannic.jpg?utm_source=x'))
  for (const no of ['http://upload.wikimedia.org/wikipedia/commons/a/ab/X.jpg', 'https://upload.wikimedia.org.evil.com/wikipedia/commons/a/ab/X.jpg', 'https://upload.wikimedia.org/wikipedia/en/a/ab/X.jpg', 'https://commons.wikimedia.org/wiki/File:X.jpg']) assert.ok(!isCommonsFile(no), no)
  assert.equal(commonsSized(file + '?utm_source=x', 500), 'https://upload.wikimedia.org/wikipedia/commons/thumb/5/54/HMHS_Britannic_at_Moudros%2C_October_1916.jpg/500px-HMHS_Britannic_at_Moudros%2C_October_1916.jpg')

  // A search where Commons has the only picture: the picker gets it inline, and the pick is copied before use.
  const thumb = 'https://upload.wikimedia.org/wikipedia/commons/thumb/5/54/Ship.jpg/1920px-Ship.jpg'
  const page = { title: 'File:Ship.jpg', imageinfo: [{ url: 'https://upload.wikimedia.org/wikipedia/commons/5/54/Ship.jpg', thumburl: thumb, width: 2000, height: 1300, thumbwidth: 1920, thumbheight: 1248, mime: 'image/jpeg', extmetadata: { LicenseShortName: { value: 'Public domain' } } }] }
  const sent = []
  const fetchImpl = async (url, o = {}) => {
    const u = String(url)
    const body = o.body ? JSON.parse(o.body) : {}
    sent.push({ u, body })
    const json = (x, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => x, headers: new Headers() })
    if (o.method === 'HEAD') return { ok: true, status: 200 }
    if (u === 'https://fal.run/fal-ai/any-llm') return json({ output: '{"subject":"Ship","shots":[{"i":0,"archive":"ship","stock":"","picture":"Drawn"}]}' })
    if (u === 'https://fal.run/fal-ai/any-llm/vision') return json({ output: '{"pick": 1}' })
    if (u.startsWith('https://commons.wikimedia.org/')) return json({ query: { pages: { 1: page } } })
    if (u.endsWith('/500px-Ship.jpg')) return { ok: true, status: 200, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]).buffer }
    return json({}, false)
  }
  const copied = []
  const mirror = async (u) => { copied.push(u); return 'https://store.example/ship.jpg' }
  const [r] = await runDocumentaryFind({ shots: [{ i: 0, text: 'The ship.' }], topic: 'Ship', falKey: 'k', mirror, fetchImpl })
  assert.equal(r.url, 'https://store.example/ship.jpg', 'the copy is used, never the Wikimedia link')
  assert.deepEqual(copied, [thumb])
  const vision = sent.find((x) => x.u.endsWith('/vision'))
  assert.match(vision.body.image_urls[0], /^data:image\/jpeg;base64,/, 'the picker saw it inline')
  assert.ok(!sent.some((x) => x.u === thumb && x.body?.model), 'Wikimedia is never handed to fal')
  // Without Railway's copy a Commons pick isn't used.
  const [none] = await runDocumentaryFind({ shots: [{ i: 0, text: 'The ship.' }], topic: 'Ship', falKey: 'k', fetchImpl })
  assert.equal(none.url, '')

  // Kept Commons finds carry no usable link: they are copied when swapped in or borrowed.
  const alt = altOf({ source: 'commons', kind: 'photo', url: thumb, thumb, fit: true })
  assert.deepEqual([alt.url, alt.files], ['', thumb])
  assert.equal(await resolveAlt(alt, { mirror }), 'https://store.example/ship.jpg')
  assert.equal(await resolveAlt(alt), '', 'nothing without the copy step')
  assert.equal(await resolveAlt({ ...alt, files: 'https://evil.example/x.jpg' }, { mirror }), '')
  const capped = capDrawn([{ i: 0, url: 'real.jpg' }, { i: 1, url: '', alts: [alt] }, { i: 2, url: '' }], 0)
  assert.equal(capped.borrow[1].url, '')
  assert.equal(capped.borrow[1].open.files, thumb, 'borrowed as a file to copy first')
  const html = fs.readFileSync('dashboard/index.html', 'utf8')
  assert.match(html, /f\.open \? \(await findFootage\(\{ resolve: f\.open \}\)/)
  assert.match(fs.readFileSync('lib/video-run.js', 'utf8'), /\{ resolve: b\.open \}/)
  const routes = fs.readFileSync('api/youtube/[...path].js', 'utf8')
  assert.match(routes, /subpath: 'faceless\/footage\/mirror'/)
  assert.match(routes, /resolveAlt\(body\.resolve, \{ mirror \}\)/)
})

test('a picture sent inline reaches Claude as base64, a link as a link', async () => {
  const { imageBlock } = await import('../lib/claude.js')
  assert.deepEqual(imageBlock('data:image/jpeg;base64,AAAA'), { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } })
  assert.deepEqual(imageBlock('https://x/y.jpg'), { type: 'image', source: { type: 'url', url: 'https://x/y.jpg' } })
})

test('a documentary episode opens in its own shape and length, not the channel\'s saved Short length on a wide video', () => {
  const bs = fs.readFileSync('lib/brand-studio.js', 'utf8')
  assert.match(bs, /if \(usesFootage\(p\.visualStyle\)\) \{ const f = documentaryFormat\(\{ style: p\.visualStyle, aspect: ep\.aspect, durationId: ep\.durationId \}\); ep\.aspect = f\.aspect; ep\.durationId = f\.durationId \}/)
})

test('topic ideas: viral videos from the YouTube API (kept a day), click-worthy but true, and documentaries ranked by real footage', async () => {
  const R = await import('../lib/topic-research.js')
  const { channelPrompt, parseChannelResponse, runChannelAgent } = await import('../lib/channel-agent.js')
  // YouTube wants every word, so only the key words: no "famous", "and", "how", "lived"…
  assert.equal(R.viralQuery({ about: 'Channel about famous ships, wrecks and voyages', genre: 'documentary' }), 'ships wrecks voyages documentary')
  assert.equal(R.viralQuery({ about: 'Channel about how ordinary people lived in ancient Rome' }), 'ancient rome')
  assert.equal(R.viralQuery({ about: 'Channel about famous ships, wrecks and voyages', genre: 'documentary' }, 2), 'ships wrecks documentary')
  assert.equal(R.isoSeconds('PT1H2M3S'), 3723)
  assert.equal(R.shortCount(12400000), '12.4M')
  const items = [
    { snippet: { title: 'Short one', channelTitle: 'A' }, statistics: { viewCount: '9000000' }, contentDetails: { duration: 'PT45S' } },
    { snippet: { title: 'The Wreck &amp; the Storm', channelTitle: 'B' }, statistics: { viewCount: '3000000' }, contentDetails: { duration: 'PT14M' } },
    { snippet: { title: 'Bigger', channelTitle: 'C' }, statistics: { viewCount: '5000000' }, contentDetails: { duration: 'PT21M' } },
    { snippet: { title: 'Not a hit', channelTitle: 'D' }, statistics: { viewCount: '90000' }, contentDetails: { duration: 'PT30M' } },
  ]
  assert.deepEqual(R.pickViral(items).map((v) => v.title), ['Bigger', 'The Wreck & the Storm'], 'long-form hits only (100K views or more), most views first')
  // No key: no YouTube call at all.
  let calls = 0
  assert.deepEqual(await R.findViral({ about: 'ships', env: {}, fetchImpl: async () => { calls++ } }), [])
  assert.equal(calls, 0)
  // With a key: official API only, and the answer is kept for a day.
  const urls = []
  const store = new Map()
  const fetchImpl = async (u) => { urls.push(String(u)); return { ok: true, json: async () => (String(u).includes('/search') ? { items: [{ id: { videoId: 'a' } }, { id: { videoId: 'b' } }] } : { items }) } }
  const cache = { get: async (k) => store.get(k), set: async (k, v, ttl) => { store.set(k, v); assert.equal(ttl, 86400) } }
  const v1 = await R.findViral({ about: 'Channel about ships', env: { YOUTUBE_API_KEY: 'k' }, fetchImpl, cache })
  assert.equal(v1.length, 2)
  assert.ok(urls.every((u) => u.startsWith('https://www.googleapis.com/youtube/v3/')), 'never YouTube pages or feeds')
  assert.match(urls[0], /order=viewCount/)
  const first = urls.length
  await R.findViral({ about: 'Channel about ships', env: { YOUTUBE_API_KEY: 'k' }, fetchImpl, cache })
  assert.equal(urls.length, first, 'the second time comes from the day\'s copy')
  // Too few hits: one more search with fewer words, then no more.
  urls.length = 0; store.clear()
  await R.findViral({ about: 'Channel about famous ships, wrecks and voyages', genre: 'documentary', env: { YOUTUBE_API_KEY: 'k' }, fetchImpl, cache })
  assert.equal(urls.filter((u) => u.includes('/search')).length, 2)
  assert.match(urls.filter((u) => u.includes('/search'))[1], /q=ships\+wrecks\+documentary/)
  // The prompt: viral titles with views, click-worthy but true, and 8 documentary ideas with archive phrases.
  const doc = channelPrompt({ genre: 'documentary', about: 'ships', style: 'doc_footage', viral: [{ title: 'The Wreck', views: 3000000 }] })
  assert.match(doc, /- The Wreck \(3M views\)/)
  assert.match(doc, /hard not to click/)
  assert.match(doc, /Every claim must be true: never hint at secrets/)
  assert.match(doc, /"archive":\[the 8 archive phrases/)
  assert.doesNotMatch(channelPrompt({ genre: 'history', about: 'Rome' }), /archive phrases/)
  const parsed = parseChannelResponse('{"name":"Hull","genre":"documentary","topics":["One ship that sank in 1916","Two","The airship that burned in 1937"],"archive":["Britannic 1916","x","Hindenburg 1937"]}', { max: 8 })
  assert.deepEqual(parsed.topics, ['One ship that sank in 1916', 'The airship that burned in 1937'])
  assert.deepEqual(parsed.archive, ['Britannic 1916', 'Hindenburg 1937'], 'each phrase stays with its topic')
  // The agent: documentaries keep the four ideas with the most real footage.
  const reply = { ok: true, json: async () => ({ output: JSON.stringify({ name: 'Hull', genre: 'documentary', topics: ['Topic number one here', 'Topic number two here', 'Topic number three here', 'Topic number four here', 'Topic number five here'], archive: ['a', 'b', 'c', 'd', 'e'] }) }) }
  const footage = { a: 2, b: 40, c: 7, d: 0, e: 12 }
  const out = await runChannelAgent({ genre: 'documentary', about: 'ships', style: 'doc_footage', falKey: 'k', fetchImpl: async () => reply, research: { findViral: async () => [], rankByFootage: (ideas) => Promise.resolve(ideas.map((x) => ({ topic: x.topic, footage: footage[x.archive] })).sort((p, q) => (q.footage >= R.MIN_FOOTAGE) - (p.footage >= R.MIN_FOOTAGE) || q.footage - p.footage)) } })
  assert.deepEqual(out.topics, ['Topic number two here', 'Topic number five here', 'Topic number three here', 'Topic number one here'])
  assert.deepEqual(out.footage, [40, 12, 7, 2])
})

test('the new-channel page waits long enough for viral and footage checks, and says it is a documentary', () => {
  const cc = fs.readFileSync('lib/channel-creator.js', 'utf8')
  assert.match(cc, /new Promise\(\(r\) => setTimeout\(\(\) => r\(null\), 45000\)\)/)
  assert.match(cc, /const style = c\.kind === 'doc' \? 'doc_footage' : c\.style \|\| ''/)
  assert.match(cc, /genre: c\.kind === 'doc' \? 'documentary'/)
})

test('"Let agent choose": niche ideas ranked by YouTube views (and footage for documentaries), shared and kept 3 days', async () => {
  const R = await import('../lib/topic-research.js')
  assert.deepEqual(R.NICHE_TYPES, ['history', 'education', 'kids', 'storytelling', 'documentary'])
  assert.ok(R.NICHE_IDEAS.documentary.every((n) => n.archive), 'documentary ideas carry an archive phrase')
  assert.ok(Object.values(R.NICHE_IDEAS).flat().length <= 35, 'at most ~35 searches every 3 days')
  // The middle of the top three decides, so one freak hit can't; thin documentaries go last.
  const ranked = R.rankNicheEvidence([
    { idea: 'freak', top: [279e6, 1e6, 1e6] },
    { idea: 'steady', top: [20e6, 15e6, 13e6] },
    { idea: 'thin', top: [90e6, 80e6, 70e6], footage: 3 },
    { idea: 'real', top: [10e6, 9e6, 8e6], footage: 40 },
  ])
  assert.deepEqual(ranked.map((x) => x.idea), ['steady', 'real', 'freak', 'thin'])
  // No key: the ideas in order with no numbers, and nothing kept, so the next visitor tries again.
  const store = new Map()
  const cache = { get: async (k) => store.get(k), set: async (k, v, ttl) => { store.set(k, v); assert.equal(ttl, 3 * 86400) } }
  const plain = await R.rankNiches('history', { env: {}, cache })
  assert.equal(plain.length, R.NICHE_IDEAS.history.length)
  assert.equal(store.size, 0)
  assert.deepEqual(await R.rankNiches('nope', { env: {}, cache }), [])
  // The route is public (the landing page uses it), and both buttons use it with a ready-made fallback.
  const routes = fs.readFileSync('api/youtube/[...path].js', 'utf8')
  assert.ok(routes.indexOf("sub === 'niches'") < routes.indexOf('await requireUser(req)'), 'public, before sign-in')
  const cc = fs.readFileSync('lib/channel-creator.js', 'utf8')
  assert.match(cc, /fetch\('\/api\/youtube\/niches\?type='/)
  assert.match(cc, /Top videos in this niche: \$\{views\} views/)
  assert.match(cc, /const list = HERO_IDEAS\[type\] \|\| HERO_IDEAS\.history/, 'ready-made ideas when the ranking is missing')
  const home = fs.readFileSync('home/index.html', 'utf8')
  assert.match(home, /fetch\('\/api\/youtube\/niches\?type=' \+ encodeURIComponent\(cat\)\)/)
  assert.match(home, /<p class="lp-why" id="lp-why" hidden><\/p>/)
  assert.match(fs.readFileSync('scripts/local-preview.mjs', 'utf8'), /\/api\/youtube\/niches'\) return localNiches/)
})

test('a clip the joining service can\'t download becomes its still picture, and the video carries on', async () => {
  const { planJoin, stepJoin } = await import('../lib/scene-join.js')
  const scenes = [
    { i: 0, start: 0, end: 5, image: 'https://x/photo0.jpg' },
    { i: 1, start: 5, end: 10, clip: 'https://bad.example/film.mp4', clipSeconds: 30, thumb: 'https://x/film-frame.jpg' },
    { i: 2, start: 10, end: 15, clip: 'https://nasa.example/clip.mp4', clipSeconds: 20 },
    { i: 3, start: 15, end: 20, image: 'https://x/photo3.jpg' },
  ]
  const plan = planJoin(scenes, { viaFrames: true })
  const trims = plan.tasks.filter((t) => t.op === 'trim')
  assert.equal(trims.length, 2, 'every documentary clip is cut first, even one that starts at 0, so it is cropped afterwards')
  assert.equal(trims[0].fallback[0].url, 'https://x/film-frame.jpg', 'its own preview frame')
  assert.equal(trims[1].fallback[0].url, 'https://x/photo3.jpg', 'or the nearest picture when it has none')
  // The bad film fails every time; everything else works.
  let n = 0
  const call = async (body) => {
    if (body.url === 'https://bad.example/film.mp4') throw Object.assign(new Error('Unable to download video'), { status: 422 })
    return { url: 'https://out/' + body.op + '-' + (n++) + '.mp4' }
  }
  let r
  for (let k = 0; k < 20; k++) { r = await stepJoin(plan, call); if (r.finished) break }
  assert.equal(r.finished, true, 'the video is joined instead of stopping')
  const fell = plan.tasks.find((t) => t.fellBack)
  assert.equal(fell.op, 'frames')
  assert.equal(fell.input.images[0].url, 'https://x/film-frame.jpg')
  // A step with nothing to fall back on still stops the video, as before.
  const bare = planJoin([{ i: 0, start: 0, end: 5, clip: 'https://bad.example/film.mp4' }], { viaFrames: true })
  bare.tasks[0].fallback = null
  await assert.rejects(async () => { for (let k = 0; k < 10; k++) await stepJoin(bare, call) }, /Joining the scenes failed/)
})
