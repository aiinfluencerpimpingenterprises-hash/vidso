import test from 'node:test'
import assert from 'node:assert/strict'
import { localAfterPull, pushBody } from '../lib/channel-sync.js'
import { cleanStored, mcpFromStored, mergeFromApp, storedFromMcp } from '../lib/channel-store.js'
import { normalizeChannel } from '../lib/tubeops-mcp.js'

const ch = (id, extra = {}) => ({ id, name: id, ...extra })

test('first sync: both sides keep their channels, and this browser sends its own up', () => {
  const out = localAfterPull([ch('a')], [ch('b')], null)
  assert.deepEqual(out.list.map((c) => c.id), ['a', 'b'])
  assert.ok(out.changed && out.needsPush)
})

test('a channel made from Claude shows up in the app, one deleted from Claude goes away', () => {
  const out = localAfterPull([ch('a'), ch('gone')], [ch('a'), ch('new')], ['a', 'gone'])
  assert.deepEqual(out.list.map((c) => c.id), ['a', 'new'])
  assert.ok(out.changed)
  assert.ok(!out.needsPush)
})

test('a channel deleted or made in the app is sent up, not brought back', () => {
  const out = localAfterPull([ch('a'), ch('mine')], [ch('a'), ch('deleted-here')], ['a', 'deleted-here'])
  assert.deepEqual(out.list.map((c) => c.id), ['a', 'mine'])
  assert.ok(out.needsPush)
  assert.deepEqual(pushBody(out.list, ['a', 'deleted-here']).removed, ['deleted-here'])
})

test('the server copy of a channel wins, and nothing changes when both agree', () => {
  assert.equal(localAfterPull([ch('a', { name: 'old' })], [ch('a', { name: 'new' })], ['a']).list[0].name, 'new')
  assert.equal(localAfterPull([ch('a')], [ch('a')], ['a']).changed, false)
})

test('the app saving its channels keeps what only Claude sets (music, its videos)', () => {
  const server = [cleanStored({ id: 'a', name: 'A', music: 'chill', videos: [{ id: 'r1' }] })]
  const merged = mergeFromApp(server, { list: [{ id: 'a', name: 'A2', visualStyle: 'comic' }, { id: 'b', name: 'B' }], removed: [] })
  assert.equal(merged[0].name, 'A2')
  assert.equal(merged[0].music, 'chill')
  assert.deepEqual(merged[0].videos, [{ id: 'r1' }])
  assert.equal(merged.length, 2)
  assert.deepEqual(mergeFromApp(merged, { list: [], removed: ['a'] }).map((c) => c.id), ['b'])
  // Junk from the browser is not stored.
  assert.equal(cleanStored({ id: 'x', password: 'p' }).password, undefined)
})

test('an app channel reads the same in Claude, and a Claude change keeps the app-only fields', () => {
  const app = cleanStored({ id: 'p1', name: 'Space', about: 'Space facts', visualStyle: 'comic', visualMode: 'balanced', voiceId: 'v', voiceLabel: 'Roger', durationId: 'long_300', aspect: '16:9', captions: 'neon', angle: 'story', avatarUrl: 'https://a/x.png' })
  const m = normalizeChannel(mcpFromStored(app))
  assert.equal(m.style, 'comic')
  assert.equal(m.mode, 'balanced')
  assert.equal(m.captions, 'neon')
  const back = storedFromMcp({ ...m, music: 'pulse', captions: 'none' }, app)
  assert.equal(back.angle, 'story')
  assert.equal(back.avatarUrl, 'https://a/x.png')
  assert.equal(back.captions, 'neon') // the app keeps its look; "no captions" is the connector's own setting
  assert.equal(back.captionsOff, true)
  assert.equal(normalizeChannel(mcpFromStored(back)).captions, 'none')
})
