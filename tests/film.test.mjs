import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  FILM_IMAGE_MODEL, FILM_STYLES, MAX_SHOT_REFS, bibleItems, cleanBible, cutShots, filmClipSeconds, filmPictureRequest, filmRefCount,
  filmScenes, filmShotCount, sceneShot, shotMotionPrompt, shotPrompt, shotRefs, timedWords, usesFilm,
} from '../lib/film.js'
import { cleanCuts, runFilmPlanner } from '../lib/film-agent.js'
import { CHECK_WAIT_MS, REDRAW_WAIT_MS, _resetShotChecksForTests, checkShot, rememberShot, saysBroken } from '../lib/shot-check.js'
import { VISUAL_STYLES, sceneMotionPrompt } from '../lib/visual-styles.js'
import { creditCharge, estimateVideoCredits, usesSceneAllowance } from '../lib/studio-credits.js'
import { falImageInput } from '../lib/fal-image.js'
import { advanceRun, newRun } from '../lib/video-run.js'

const frames = (s) => Math.round(s.end * 24) - Math.round(s.start * 24)
/** A made-up narration: sentences, commas and uneven pauses, the same every time. */
function narration(count, seed) {
  let r = seed
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647
  let t = 0.1
  return Array.from({ length: count }, (_, i) => {
    const start = t
    const end = start + 0.14 + rnd() * 0.45
    const stop = rnd() < 0.09 ? '.' : rnd() < 0.08 ? ',' : ''
    t = end + (stop === '.' ? 0.3 + rnd() * 0.9 : stop ? 0.15 + rnd() * 0.3 : 0.02) + (rnd() < 0.01 ? 4 : 0)
    return { word: 'w' + i + stop, start, end }
  })
}

test('cuts have no gaps, fit their clips, and never go past what the video is priced on', () => {
  for (const pace of ['normal', 'rapid']) for (let seed = 1; seed <= 30; seed++) {
    const words = narration(20 + seed * 12, seed * 7919)
    const duration = +(words.at(-1).end + 0.4).toFixed(2)
    const cuts = cutShots({ words, text: words.map((w) => w.word).join(' '), duration, pace })
    const why = `${pace} ${seed}`
    assert.ok(cuts.length > 0 && cuts.length <= filmShotCount(duration, pace), why)
    assert.equal(cuts[0].start, 0, why)
    assert.equal(cuts.at(-1).end, duration, why)
    cuts.forEach((c, i) => {
      assert.equal(c.i, i, why)
      if (i) assert.equal(c.start, cuts[i - 1].end, why)
      assert.ok(frames(c) > 0 && frames(c) <= (filmClipSeconds(c) === 3 ? 73 : 107), `${why} shot ${i}: ${frames(c)} frames`)
    })
    const clips = cuts.reduce((n, c) => n + creditCharge({ kind: 'video', scene: true, model: 'h3-max-turbo', duration: filmClipSeconds(c) }), 0)
    assert.ok(clips <= estimateVideoCredits({ seconds: duration, mode: 'cinematic', pace }).animation, why)
  }
})

test('a long rapid video stays within the most scenes there can be', () => {
  for (const seconds of [400, 401, 510, 600]) {
    const words = narration(Math.round(seconds * 2.6), seconds)
    const scale = seconds / words.at(-1).end
    const timed = words.map((w) => ({ ...w, start: w.start * scale, end: w.end * scale }))
    const cuts = cutShots({ words: timed, text: timed.map((w) => w.word).join(' '), duration: seconds, pace: 'rapid' })
    assert.ok(cuts.length <= filmShotCount(seconds, 'rapid') && filmShotCount(seconds, 'rapid') <= 160, `${seconds}: ${cuts.length}`)
    assert.equal(cuts.at(-1).end, seconds)
    assert.equal(cleanCuts(cuts.map((c) => ({ text: c.text, seconds: 3 }))).length, cuts.length, 'the planner sees every shot')
    assert.ok(cuts.every((c) => frames(c) <= (filmClipSeconds(c) === 3 ? 73 : 107)))
    const clips = cuts.reduce((n, c) => n + (filmClipSeconds(c) === 3 ? 6 : 8), 0)
    assert.ok(clips <= estimateVideoCredits({ seconds, mode: 'cinematic', pace: 'rapid' }).animation)
  }
})

test('cuts land between sentences when they can, and work without word times or words', () => {
  const words = ['The', 'old', 'man', 'went', 'home', 'again.', 'Nobody', 'saw', 'him', 'leave', 'that', 'night.'].map((word, i) => ({ word, start: i * 0.65, end: i * 0.65 + 0.5 }))
  const cuts = cutShots({ words, text: words.map((w) => w.word).join(' '), duration: 7.8 })
  assert.deepEqual(cuts.map((c) => c.text), ['The old man went home again.', 'Nobody saw him leave that night.'])
  const text = Array.from({ length: 150 }, (_, i) => 'word' + i + (i % 12 === 11 ? '.' : '')).join(' ')
  assert.ok(cutShots({ text, duration: 60 }).length <= 15)
  // Half the words missing: their times can't be trusted for the rest.
  assert.equal(timedWords([{ text: 'word0', start: 0, end: 1 }], text, 60).length, 150)
  assert.deepEqual(cutShots({ text: '', duration: 10 }), [])
  assert.deepEqual(cutShots({ text: 'a b', duration: 0 }), [])
})

test('only fully animated videos, in the styles it improved, get the film look', () => {
  assert.equal(usesFilm({ style: 'dark_fantasy', mode: 'cinematic' }), true)
  for (const mode of ['cheapest', 'balanced', '', undefined]) assert.equal(usesFilm({ style: 'dark_fantasy', mode }), false)
  assert.equal(usesFilm({ style: 'comic', mode: 'cinematic', look: { note: 'a copied look' } }), false)
  assert.equal(usesFilm({ style: 'comic', mode: 'cinematic', look: null }), true)
  const without = VISUAL_STYLES.map((s) => s.id).filter((id) => !usesFilm({ style: id, mode: 'cinematic' }))
  // The seven from 2 Dec 2026 keep the look they were tested with (one animated picture a scene).
  assert.deepEqual(without.sort(), ['bold_cartoon', 'bold_stick', 'collage', 'creepy_cartoon', 'doc_footage', 'glow_flat', 'marker_board', 'paint_cartoon', 'paint_stick', 'real_3d', 'round_cartoon', 'stickman_cartoon', 'story_stick'])
  assert.ok(Object.keys(FILM_STYLES).every((id) => VISUAL_STYLES.some((s) => s.id === id)))
})

test('the price is the most it can cost, and every other video costs what it did', () => {
  const price = (seconds, more = {}) => estimateVideoCredits({ seconds, mode: 'cinematic', style: 'comic', ...more }).total
  assert.deepEqual([15, 60, 180, 300, 600].map((s) => price(s)), [69, 209, 600, 984, 1936]) // a Short (90 sec or less) pays 1 minute credit
  assert.equal(price(180, { character: true }), 596, 'a saved character already has its reference')
  // Other animated videos: minutes, clips and a 4-credit picture for each of the 45 scenes.
  assert.equal(price(180, { style: 'collage' }), 384 + 45 * 4)
  assert.equal(price(180, { style: 'stickman_cartoon' }), 384 + 45 * 4)
  assert.equal(price(180, { look: 'copied' }), 384 + 45 * 4)
  assert.equal(estimateVideoCredits({ seconds: 180, mode: 'balanced', style: 'comic' }).total, 144 + 45 * 4)
  assert.equal(estimateVideoCredits({ seconds: 180, style: 'comic' }).total, 24 + 26 * 4) // a still scene every 7 seconds
  // Each picture is charged what the estimate says, is never free, and a bigger one isn't cheaper.
  const pic = (more) => creditCharge({ kind: 'image', model: FILM_IMAGE_MODEL, scene: true, resolution: '1K', numImages: 1, ...more })
  assert.equal(pic({}), 4)
  assert.equal(pic({ numImages: 4 }), 16)
  assert.equal(pic({ resolution: '4K' }), 6) // fal's 4K price ($0.138), above the 2K scene size
  assert.equal(usesSceneAllowance({ scene: true, model: FILM_IMAGE_MODEL, refs: [] }), false)
})

const BIBLE = {
  era: 'Ancient Greece, with open clay oil lamps', palette: 'gold and blue',
  cast: [{ name: 'Pandora', look: 'A young woman in a cream dress', url: 'https://x/p.jpg' }],
  places: [{ name: 'Bedroom', look: 'A white room', url: 'https://x/b.jpg' }, { name: 'Yard', look: 'A stone yard', url: 'https://x/y.jpg' }],
  objects: [{ name: 'The jar', look: 'A clay jar', url: 'https://x/j.jpg' }, { name: 'Lamp', look: 'A clay lamp' }],
}

test('a shot is drawn from its own references, and one with none borrows the last place', () => {
  const shots = [
    { i: 0, prompt: 'a', cast: ['Pandora'], place: 'Yard', objects: ['The jar', 'Lamp'] },
    { i: 1, prompt: 'Far hills, nobody in it.', cast: [], place: '', objects: [] },
    { i: 2, prompt: 'c', cast: [], place: 'Bedroom', objects: [] },
  ]
  assert.deepEqual(shotRefs(shots[0], shots, BIBLE).map((x) => x.url), ['https://x/p.jpg', 'https://x/y.jpg', 'https://x/j.jpg'], 'the lamp has no picture yet')
  assert.deepEqual(shotRefs(shots[1], shots, BIBLE).map((x) => x.name), ['Yard'])
  assert.deepEqual(shotRefs({ ...shots[1], i: 0 }, [{ ...shots[1], i: 0 }], BIBLE).map((x) => x.name), ['Bedroom'])
  assert.deepEqual(shotRefs(shots[0], shots, { ...BIBLE, cast: [], places: [], objects: [] }), [])
  const many = { cast: [], places: [], objects: Array.from({ length: 14 }, (_, k) => ({ name: 'o' + k, look: 'x', url: 'https://x/' + k })) }
  assert.equal(shotRefs({ i: 0, objects: many.objects.map((x) => x.name) }, [], many).length, MAX_SHOT_REFS)
})

test('only references see the style picture, and only shots are checked', () => {
  const ref = filmPictureRequest({ item: { ...BIBLE.places[0], kind: 'places' }, bible: BIBLE, style: 'comic', aspect: '9:16' })
  assert.match(ref.image_urls[0], /^https:\/\/.*comic\.jpg/)
  assert.equal(ref.aspect_ratio, '9:16')
  assert.equal(ref.check, undefined)
  assert.equal(filmPictureRequest({ item: { ...BIBLE.cast[0], kind: 'cast' }, bible: BIBLE, style: 'comic', aspect: '9:16' }).aspect_ratio, '16:9')
  const shot = { i: 0, prompt: 'Close view of Pandora.', cast: ['Pandora'], place: 'Bedroom', objects: [], time: 'deep night' }
  const req = filmPictureRequest({ shot, shots: [shot], bible: BIBLE, style: 'comic' })
  assert.deepEqual(req.image_urls, ['https://x/p.jpg', 'https://x/b.jpg'])
  assert.equal(req.check, true)
  assert.match(req.prompt, /It is deep night\./)
  assert.match(req.prompt, /image 1 is the character "Pandora"/)
  // More references than other models take.
  const built = falImageInput(req.model, req.prompt, { aspect: '16:9', num_images: 1, resolution: '1K', image_urls: Array.from({ length: 12 }, (_, k) => 'https://x/' + k) })
  assert.equal(built.endpoint, 'google/nano-banana-2.1/edit')
  assert.equal(built.input.image_urls.length, 9)
  assert.equal(falImageInput('nano-banana', 'x', { image_urls: Array(9).fill('https://x/1') }).input.image_urls.length, 4)
})

test('each style keeps its own look, and a shot with nobody in it never mentions people', () => {
  const shot = { i: 0, prompt: 'Wide view of a red hill, nobody in it.', cast: [], place: '', objects: [], time: 'bright day' }
  for (const id of Object.keys(FILM_STYLES)) {
    const s = VISUAL_STYLES.find((x) => x.id === id)
    const p = shotPrompt({ shot, refs: [], style: id, bible: BIBLE })
    assert.match(p, /Only scenery and objects\./, id)
    assert.doesNotMatch(p, /nobody in it|two hands at most/, id)
    if (s.who) assert.ok(!p.includes(s.who), id)
    assert.equal(/fully painted/.test(p), FILM_STYLES[id] === 'painted', id)
    assert.equal(/bright rim/.test(p), FILM_STYLES[id] !== 'plain', id)
  }
  assert.doesNotMatch(shotPrompt({ shot, refs: [], style: 'pencil', bible: BIBLE }), /red hill/)
})

test('the animation names the time of day and leaves out the words that turned night into sunrise', () => {
  const p = shotMotionPrompt({ shot: { i: 0, prompt: 'x', motion: 'The woman turns.', camera: 'push in', time: 'deep night' }, style: 'dark_fantasy' })
  assert.match(p, /It is deep night the whole time\./)
  assert.match(p, /The camera slowly pushes in\./)
  assert.doesNotMatch(p, /warm light|rim light|haze|cinematic light/)
  assert.match(sceneMotionPrompt({ motion: 'x', style: 'pencil', time: 'evening' }), /light-grey shading/)
  // Videos without the film look are animated as before.
  assert.match(sceneMotionPrompt({ motion: 'x', style: 'dark_fantasy' }), /thin warm rim light/)
})

const CUTS = Array.from({ length: 40 }, (_, i) => ({ text: 'Line ' + i + '.', seconds: 4 }))
const answer = (fn) => async (_, o) => {
  const { prompt } = JSON.parse(o.body)
  const out = fn(prompt)
  return out ? { ok: true, json: async () => ({ output: '```json\n' + JSON.stringify(out) + '\n```' }) } : { ok: false, json: async () => ({}) }
}
const indexes = (prompt) => (prompt.match(/Write these shots: ([\d, ]+)/)?.[1] || '').split(',').map(Number)

test('the planner checks everything it is sent and everything the model returns', async () => {
  const base = { topic: 'Pandora', style: 'comic', cuts: CUTS, falKey: 'k' }
  const run = (body, fn) => runFilmPlanner({ body: { ...base, ...body }, falKey: 'k', fetchImpl: answer(fn) })
  const none = () => assert.fail('nothing should be sent')
  for (const bad of [{ cuts: [] }, { step: 'list' }, { step: 'shots', bible: BIBLE, list: [] }, { step: 'other', bible: BIBLE }, { step: 'bible', style: '' }, { step: 'bible', cuts: [{ text: ' ' }] }]) {
    await assert.rejects(run(bad, none), (e) => e.status === 400, JSON.stringify(bad).slice(0, 60))
  }
  assert.equal(cleanCuts(Array(500).fill({ text: 'x'.repeat(900), seconds: 999 })).length, 160)
  assert.equal(cleanCuts([{ text: 'x'.repeat(900), seconds: 999 }])[0].seconds, 10)

  // A saved character leads, with its own picture. The model can't add addresses, repeats, or more than the price covers.
  const { bible } = await run({ step: 'bible', character: 'An old detective', character_url: 'https://mine/c.jpg' }, () => ({
    era: 'x', cast: [{ name: 'Bob', look: 'A man', url: 'https://evil/1' }, { name: 'bob', look: 'Again' }],
    places: Array.from({ length: 20 }, (_, i) => ({ name: 'P' + i, look: 'A place' })), objects: [{ name: 'Cup', look: 'A cup' }],
  }))
  assert.deepEqual(bible.cast.map((x) => [x.name, x.url]), [['Main character', 'https://mine/c.jpg'], ['Bob', undefined]])
  assert.ok(bibleItems(bible).length <= filmRefCount(160))
  assert.ok((await run({ step: 'bible', cuts: CUTS.slice(0, 4) }, () => ({ ...BIBLE, places: Array.from({ length: 9 }, (_, i) => ({ name: 'P' + i, look: 'x' })) })).then((o) => bibleItems(o.bible))).length <= filmRefCount(16))
  assert.equal(cleanBible({ cast: [] }), null)
})

test('a long film is planned in batches, asks again for what was left out, and knows no strangers', async () => {
  const base = { topic: 'Pandora', style: 'comic', cuts: CUTS }
  let calls = 0
  const { list } = await runFilmPlanner({ body: { ...base, step: 'list', bible: BIBLE }, falKey: 'k', fetchImpl: answer((p) => {
    calls++
    const m = p.match(/Plan only lines (\d+) to (\d+)/)
    const [a, b] = m ? [Number(m[1]), Number(m[2])] : [0, 39]
    const all = Array.from({ length: b - a + 1 }, (_, k) => ({ i: a + k, shot: 'Wide', what: 'Shot ' + (a + k), state: '', time: a + k > 20 ? 'deep night' : 'noon' }))
    return { shots: calls === 1 ? all.filter((s) => s.i !== 5) : all.concat({ i: 999, what: 'stranger' }) }
  }) })
  assert.equal(calls, 3, 'two batches, then one for the shot left out')
  assert.deepEqual(list.map((s) => s.i), CUTS.map((_, i) => i))
  assert.equal(list[5].what, 'Shot 5')
  assert.equal(list[3].time, 'bright day', 'a time it doesn\'t know is daytime')
  assert.equal(list[30].time, 'deep night')

  const { shots } = await runFilmPlanner({ body: { ...base, step: 'shots', bible: BIBLE, list, aspect: '9:16' }, falKey: 'k', fetchImpl: answer((p) => {
    assert.match(p, /tall, narrow 9:16/)
    return { shots: indexes(p).map((i) => ({ i, prompt: 'Picture ' + i, motion: 'Moves', camera: i % 2 ? 'push in' : 'spin around', cast: ['pandora', 'Zeus'], place: 'The jar', objects: ['The jar'] })) }
  }) })
  assert.equal(shots.length, 40)
  assert.deepEqual([shots[0].cast, shots[0].place, shots[0].objects, shots[0].camera, shots[1].camera, shots[30].time], [['Pandora'], '', ['The jar'], 'still', 'push in', 'deep night'])
  // Mostly nothing back is a failure to try again, not a film made of blanks.
  await assert.rejects(runFilmPlanner({ body: { ...base, step: 'shots', bible: BIBLE, list }, falKey: 'k', fetchImpl: answer(() => null) }), (e) => !e.status)
})

// ── The body check ──────────────────────────────────────────────────────────
function fakeFal({ check = '{"broken":false}', redraw = 'https://fal.media/new.jpg', checkStatus = 'COMPLETED' } = {}) {
  const started = []
  const json = (data, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => data })
  return {
    started,
    fetchImpl: async (url, o = {}) => {
      if (o.method === 'POST') {
        const kind = url.includes('openrouter') ? 'check' : 'redraw'
        started.push({ kind, url, body: JSON.parse(o.body) })
        return json({ status_url: `https://queue.fal.run/${kind}/status`, response_url: `https://queue.fal.run/${kind}` })
      }
      if (url.endsWith('/check/status')) return json({ status: checkStatus })
      if (url.endsWith('/redraw/status')) return json({ status: 'COMPLETED' })
      if (url.endsWith('/check')) return json({ output: check })
      return json(redraw ? { images: [{ url: redraw }] } : {}, !!redraw)
    },
  }
}
const through = async (args, times = 6) => {
  let out
  for (let k = 0; k < times; k++) { out = await checkShot(args); if (!out.pending) return out }
  return out
}

test('a good shot is checked once and kept; a broken one is drawn once more', async () => {
  _resetShotChecksForTests()
  const good = fakeFal()
  assert.deepEqual(await through({ rid: 'good-1', url: 'https://a', falKey: 'k', fetchImpl: good.fetchImpl }), { url: 'https://a' })
  await checkShot({ rid: 'good-1', url: 'https://a', falKey: 'k', fetchImpl: good.fetchImpl })
  assert.equal(good.started.length, 1)

  const bad = fakeFal({ check: 'Here: {"broken": true, "why":"hair apart"}' })
  await rememberShot('bad-1', { endpoint: 'fal-ai/nano-banana-2/edit', input: { prompt: 'p', image_urls: ['r'] } })
  const args = { rid: 'bad-1', url: 'https://a', falKey: 'k', fetchImpl: bad.fetchImpl }
  // Many pages asking at once still start each thing once.
  await Promise.all([checkShot(args), checkShot(args), checkShot(args)])
  await Promise.all([checkShot(args), checkShot(args), checkShot(args)])
  assert.deepEqual(await through(args), { url: 'https://fal.media/new.jpg', redrawn: true })
  assert.deepEqual(bad.started.map((x) => x.kind), ['check', 'redraw'])
  assert.deepEqual(bad.started[1].body, { prompt: 'p', image_urls: ['r'] })
  assert.doesNotMatch(bad.started[0].body.prompt, /Pandora|What was asked/)
  assert.equal((await checkShot(args)).url, 'https://fal.media/new.jpg', 'the same picture every time after')
})

test('whatever goes wrong with the check, the shot that was paid for is used', async () => {
  _resetShotChecksForTests()
  const base = { url: 'https://a', falKey: 'k', now: 1000 }
  assert.deepEqual(await checkShot({ ...base, rid: 'x1', fetchImpl: async () => { throw new Error('down') } }), { url: 'https://a' })
  assert.deepEqual(await through({ ...base, rid: 'x2', fetchImpl: fakeFal({ check: 'I cannot tell' }).fetchImpl }), { url: 'https://a' })
  // Broken, but there is nothing saved to draw again, or the redraw fails.
  assert.deepEqual(await through({ ...base, rid: 'x3', fetchImpl: fakeFal({ check: '{"broken":true}' }).fetchImpl }), { url: 'https://a' })
  // A check that never ends is given up.
  const slow = fakeFal({ checkStatus: 'IN_QUEUE' }).fetchImpl
  assert.equal((await checkShot({ ...base, rid: 'x4', fetchImpl: slow })).pending, true)
  assert.equal((await checkShot({ ...base, rid: 'x4', fetchImpl: slow, now: 1000 + CHECK_WAIT_MS - 1 })).pending, true)
  assert.deepEqual(await checkShot({ ...base, rid: 'x4', fetchImpl: slow, now: 1001 + CHECK_WAIT_MS }), { url: 'https://a' })
  assert.ok(REDRAW_WAIT_MS + CHECK_WAIT_MS < 4 * 60 * 1000)
  assert.equal(saysBroken('{"broken":"true"}'), false)
  assert.equal(saysBroken(''), false)
})

test('a page can ask for a check, but only a sealed job for one paid shot gets one', () => {
  const start = fs.readFileSync('api/generate/image.js', 'utf8')
  assert.match(start, /film = !wantVideo && body\.scene === true && model\.id === FILM_IMAGE_MODEL/)
  assert.match(start, /film && body\.check === true && held > 0 && \[SCENE_RESOLUTION, '1K'\]\.includes\(input\.resolution\) && Number\(input\.num_images\) === 1/)
  const status = fs.readFileSync('api/generate/image-status.js', 'utf8')
  assert.match(status, /job\?\.chk && rid && job\.rid === rid && requestIdFromQueueUrl\(responseUrl\) === rid/)
  assert.doesNotMatch(status, /body\.check/)
  const routes = fs.readFileSync('api/youtube/[...path].js', 'utf8')
  assert.ok(routes.indexOf("sub === 'film' && req.method") > routes.indexOf("if (!plan.ok && sub !== 'status')"))
})

// ── A whole server video ────────────────────────────────────────────────────
function filmRun(visual = {}, extra = {}) {
  const words = narration(40, 4242)
  const run = newRun({ id: 'film1', owner: 'u', settings: { topic: 'Pandora and the jar', durationId: 'shorts_15', durationSeconds: 15, aspect: '9:16', visual: { style: 'comic', mode: 'cinematic', pace: 'normal', ...visual } } })
  Object.assign(run, { stage: 'film_plan', script: { title: 'T', full_script: words.map((w) => w.word).join(' '), sections: [] }, media: { duration: +(words.at(-1).end + 0.2).toFixed(2), words } }, extra)
  return run
}
function filmIo({ planFails = 0, ref402 = false } = {}) {
  const sent = []
  let n = 0
  return {
    sent, now: () => Date.now(), sleep: async () => {}, budgetMs: 5000,
    call: async (_, __, path, body) => {
      sent.push({ path, body })
      if (path === '/api/youtube/film') {
        if (planFails-- > 0) throw Object.assign(new Error('busy'), { status: 502 })
        if (body.step === 'bible') return { bible: { ...BIBLE, cast: BIBLE.cast.map(({ url, ...x }) => x), places: BIBLE.places.map(({ url, ...x }) => x), objects: [] } }
        const at = body.cuts.map((_, i) => i)
        if (body.step === 'list') return { list: at.map((i) => ({ i, shot: 's', what: 'w', state: '', time: 'evening' })) }
        return { shots: at.map((i) => ({ i, prompt: 'Shot ' + i, motion: 'Moves.', camera: 'rise', cast: i ? ['Pandora'] : [], place: 'Yard', objects: [], time: 'evening' })) }
      }
      if (path === '/api/youtube/scenes') return { scenes: body.scenes.map((s) => ({ i: s.i, prompt: 'Old ' + s.i, motion: 'm' })) }
      if (path === '/api/generate/image') {
        if (ref402) throw Object.assign(new Error('Not enough credits'), { status: 402 })
        return { urls: [`https://out/${body.kind || 'image'}${n++}`] }
      }
      return {}
    },
  }
}
const until = async (run, io, stage) => { for (let k = 0; k < 20 && run.stage !== stage && run.status === 'running'; k++) await advanceRun(run, io) }

test('an animated server video plans the film, draws its references first, then draws and animates every shot', async () => {
  const run = filmRun()
  const io = filmIo()
  await until(run, io, 'compose')
  assert.equal(run.stage, 'compose', run.error)
  assert.deepEqual(io.sent.filter((x) => x.path.endsWith('/film')).map((x) => x.body.step), ['bible', 'list', 'shots'])
  const pictures = io.sent.filter((x) => x.path.endsWith('/image') && !x.body.kind).map((x) => x.body)
  const clips = io.sent.filter((x) => x.body.kind === 'video').map((x) => x.body)
  assert.equal(pictures.filter((p) => !p.check).length, 3)
  assert.ok(pictures.slice(0, 3).every((p) => !p.check), 'references come first')
  assert.equal(pictures.filter((p) => p.check).length, run.scenes.length)
  assert.equal(clips.length, run.scenes.length)
  assert.ok(pictures.every((p) => p.model === FILM_IMAGE_MODEL && p.scene === true))
  assert.deepEqual(pictures[4].image_urls, [run.film.bible.cast[0].url, run.film.bible.places[1].url])
  run.scenes.forEach((s, k) => { assert.equal(clips[k].duration, filmClipSeconds(s)); assert.equal(s.clipSeconds, clips[k].duration) })
  assert.match(clips[0].prompt, /a dark evening the whole time/)
  // It never costs more than was asked for up front.
  const spent = pictures.length * 4 + clips.reduce((t, c) => t + creditCharge({ kind: 'video', scene: true, model: c.model, duration: c.duration }), 0)
  const est = estimateVideoCredits({ seconds: run.media.duration, mode: 'cinematic', style: 'comic' })
  assert.ok(spent <= est.pictures + est.animation, `${spent} of ${est.pictures + est.animation}`)
})

test('a planner that keeps failing falls back to the look videos had before, with nothing charged', async () => {
  const run = filmRun()
  const io = filmIo({ planFails: 3 })
  await until(run, io, 'scenes_draw')
  assert.equal(run.stage, 'scenes_draw')
  assert.equal(run.film, null)
  assert.equal(io.sent.some((x) => x.path.endsWith('/image')), false)
  assert.equal(run.scenes[0].prompt, 'Old 0')
  await until(run, io, 'compose')
  assert.ok(io.sent.filter((x) => x.path.endsWith('/image') && !x.body.kind).every((x) => x.body.model === 'nano-banana-2.1'))
  // One that only fails once carries on.
  const again = filmRun()
  await until(again, filmIo({ planFails: 1 }), 'scenes_draw')
  assert.ok(again.film.bible)
})

test('out of credits for the first pictures stops the video and says why', async () => {
  const run = filmRun()
  await until(run, filmIo({ ref402: true }), 'compose')
  assert.equal(run.status, 'error')
  assert.match(run.error, /Not enough credits/)
})

test('a redrawn shot in the editor keeps its references, and older projects are redrawn as before', () => {
  const [sc] = filmScenes([{ i: 0, start: 0, end: 4, text: 'x' }], [{ i: 0, prompt: 'P', motion: 'M', camera: 'rise', time: 'evening', cast: ['Pandora'], place: 'Yard', objects: [] }])
  assert.deepEqual(sceneShot(sc), { i: 0, prompt: 'P', motion: 'M', camera: 'rise', time: 'evening', cast: ['Pandora'], place: 'Yard', objects: [] })
  const page = fs.readFileSync('dashboard/index.html', 'utf8')
  const redraw = page.slice(page.indexOf('window.fvRedrawScene'), page.indexOf('const FV_CAMERA_MOVES'))
  assert.match(redraw, /const film = !!\(sc\.film && fvState\.sceneProject\.bible\)/)
  assert.match(redraw, /film \? filmPictureRequest\(/)
  assert.match(page, /\.\.\.\(film \? \{ bible: film\.bible \} : \{\}\)/)
})
