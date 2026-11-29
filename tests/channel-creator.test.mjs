import test from 'node:test'
import assert from 'node:assert/strict'
import { CREATOR_STEPS, hueFor } from '../lib/channel-creator.js'

test('creator steps follow the reference order', () => {
  assert.deepEqual(CREATOR_STEPS.map((s) => s.id), ['topic', 'style', 'voice'])
  for (const s of CREATOR_STEPS) assert.ok(s.say.length > 10)
})

test('voice avatar colours are stable per name', () => {
  assert.equal(hueFor('Roger'), hueFor('Roger'))
  assert.ok(hueFor('Roger') >= 0 && hueFor('Roger') < 360)
  assert.notEqual(hueFor('Roger'), hueFor('Sarah'))
})

test('a video never drops off its channel: old chats shrink to just their video', async () => {
  const { keepChats, sameTitle } = await import('../lib/agents-chat.js')
  const chats = Array.from({ length: 90 }, (_, i) => ({ id: 'c' + i, ch: 'a', video: i % 2 ? `https://x/${i}.mp4` : '', thumb: 't', entries: [1], scenes: [1] }))
  const kept = keepChats(chats)
  assert.equal(kept.length, 75)
  assert.deepEqual(kept.slice(0, 60), chats.slice(0, 60))
  assert.ok(kept.slice(60).every((c) => c.video && c.ch === 'a' && c.thumb && !c.entries.length))
  assert.deepEqual(keepChats(kept), kept)
  assert.equal(sameTitle('Walking 10,000 Steps', 'walking-10-000-steps'), true)
  assert.equal(sameTitle('What Happens to Your Body in Heat', 'What Happens to Your Bo'), true)
  assert.equal(sameTitle('Too Hot', 'Too'), false)
  assert.equal(sameTitle('', ''), false)
})

test('a standard voice shows its published gender; a cloned voice is never guessed', async () => {
  const { voiceGender } = await import('../lib/genre-kit.js')
  assert.equal(voiceGender({ name: 'George', category: 'premade' }), 'male')
  assert.equal(voiceGender({ name: 'Lily', category: 'Premade' }), 'female')
  assert.equal(voiceGender({ name: 'River', category: 'premade' }), 'neutral')
  assert.equal(voiceGender({ name: 'George', category: 'cloned' }), '')
  assert.equal(voiceGender({ name: 'George', category: 'premade', gender: 'Female' }), 'female')
})

test('an unfinished episode says where it is and offers one next step', async () => {
  const { episodeStatus } = await import('../lib/studio-hub.js')
  const script = { title: 'T', words: 400 }
  const at = (st, proj = null) => { const s = episodeStatus(st, proj); return [s.kind, s.act] }
  assert.deepEqual(at({ running: true, script, crew: { voice: { state: 'working', text: 'Recording' } } }), ['making', ''])
  assert.deepEqual(at({ busyScript: true }), ['making', ''])
  assert.deepEqual(at({ script, failed: { stage: 'media', msg: 'No credits' } }), ['failed', 'retry'])
  assert.deepEqual(at({ script, runStatus: 'error', runError: 'Stopped' }), ['failed', 'open'])
  assert.deepEqual(at({ script, hasMedia: true, crew: { editor: { state: 'error' } } }, { scenes: [1] }), ['render', 'resume'])
  assert.deepEqual(at({ script, hasMedia: true }, { scenes: [1] }), ['review', 'render'])
  assert.deepEqual(at({ script }), ['draft', 'open'])
  assert.equal(episodeStatus({ script, failed: { msg: 'No credits' } }).text, 'No credits')
})

test('the making pop-up shows the real work of the agent in focus', async () => {
  const { episodeStatus, crewStage } = await import('../lib/studio-hub.js')
  const stage = (st) => crewStage(st, episodeStatus(st))
  const script = { title: 'T', words: 400, sections: [{ text: 'One.' }, { text: 'Two two.' }] }
  assert.equal(stage({ busyScript: true, topic: 'Hikers' }).mode, 'brief')
  assert.equal(stage({ running: true, script, crew: { script: { state: 'working' } } }).text, 'Two two.')
  const voice = { running: true, script, crew: { script: { state: 'done' }, voice: { state: 'working', text: 'Recording' }, agent: { state: 'working' } } }
  assert.equal(stage(voice).mode, 'voice')
  const drawn = stage({ ...voice, scenes: { drawn: 2, total: 9, images: ['https://x/1.jpg', '', 'https://x/2.jpg'] } })
  assert.deepEqual([drawn.mode, drawn.focus, drawn.images.length, drawn.total], ['scenes', 'visuals', 2, 9])
  const more = stage({ ...voice, scenes: { drawn: 3, total: 9, images: ['https://x/1.jpg', 'https://x/2.jpg', 'https://x/3.jpg'] } })
  assert.notEqual(more.key, drawn.key)
  assert.equal(stage(voice).key, stage({ ...voice, crew: { ...voice.crew, voice: { state: 'working', text: 'Part 2' } } }).key)
  assert.equal(stage({ running: true, script, hasMedia: true, media: { clips: 3 }, thumb: { url: 'https://x/t.jpg' }, crew: { editor: { state: 'working' } } }).mode, 'cut')
})

test('the crew is shown in its real order, someone is always on it, and side jobs never take over', async () => {
  const { crewNow, episodeStatus, crewStage } = await import('../lib/studio-hub.js')
  const script = { title: 'T', words: 400, sections: [{ text: 'One.' }] }
  const run = (x) => ({ running: true, script, ...x })
  const see = (st) => { const c = crewNow(st); return [c.now.id, c.rows.filter((r) => r.state === 'working').map((r) => r.id).join()] }
  assert.deepEqual(crewNow(run({})).rows.map((r) => r.id), ['script', 'publish', 'thumbnail', 'voice', 'visuals', 'render'])
  // What the user saw: script and description ready, voice not started. Voice is lit and says it is getting ready.
  const seen = run({ stage: 'media', publish: { description: 'x' }, crew: { script: { state: 'done' }, title: { state: 'done' } } })
  assert.deepEqual(see(seen), ['voice', 'voice'])
  assert.match(crewNow(seen).now.text, /Getting ready to record/)
  assert.equal(crewNow(seen).rows.findIndex((r) => r.state !== 'done'), 2) // nothing is ticked after an unticked main step
  assert.equal(crewNow(seen).percent, 26) // 15 + 3 + 40% of 20
  // Titles and the script check light the script up.
  assert.deepEqual(see(run({ stage: 'title', crew: { script: { state: 'done' }, title: { state: 'working', text: 'Writing 5 title options' } } })), ['script', 'script'])
  assert.match(crewNow(run({ stage: 'retention', crew: { script: { state: 'done' } } })).now.text, /keeps people watching/)
  assert.deepEqual(see({ running: true, crew: {} }), ['script', 'script'])
  // A thumbnail being made beside the voice doesn't take the stage.
  const beside = run({ stage: 'media', crew: { script: { state: 'done' }, voice: { state: 'working', text: 'Recording' }, thumbnail: { state: 'working', text: 'Designing' } } })
  assert.equal(crewNow(beside).now.id, 'voice')
  assert.equal(crewStage(beside, episodeStatus(beside)).mode, 'voice')
  // Scenes move the number one by one, and it never reaches 100 before the video is there.
  const at = (drawn) => crewNow(run({ hasMedia: true, publish: { description: 'x' }, thumb: { url: 'u' }, scenes: { drawn, total: 100 }, crew: { script: { state: 'done' }, voice: { state: 'done' }, agent: { state: 'working' } } })).percent
  assert.ok(at(0) < at(30) && at(30) < at(60) && at(60) < at(100) && at(100) < 99)
  const last = run({ hasMedia: true, media: { clips: 9 }, publish: { description: 'x' }, thumb: { url: 'u' }, crew: { script: { state: 'done' }, voice: { state: 'done' }, agent: { state: 'done' }, editor: { state: 'working', text: 'Rendering' } } })
  assert.deepEqual([crewNow(last).now.id, crewNow(last).percent > at(100), crewNow(last).percent < 100], ['render', true, true])
})
