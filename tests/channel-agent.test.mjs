import test from 'node:test'
import assert from 'node:assert/strict'
import { channelPrompt, parseChannelResponse } from '../lib/channel-agent.js'

test('channel prompt carries the genre and the user words', () => {
  const p = channelPrompt({ genre: 'education', about: 'channel about physics' })
  assert.match(p, /They picked this channel type.*EDUCATION:/)
  assert.match(p, /Return "genre":"education"/)
  assert.match(p, /channel about physics/)
})

test('channel response is cleaned and validated', () => {
  const out = parseChannelResponse('Sure! {"name":"“Physics Unlocked” 🚀","topics":["Why Time Slows Near Black Holes","why time slows near black holes","How Quantum Tunneling Powers Everyday Tech","ok","The Physics of Roller Coasters"]}')
  assert.equal(out.name, 'Physics Unlocked')
  assert.deepEqual(out.topics, ['Why Time Slows Near Black Holes', 'How Quantum Tunneling Powers Everyday Tech', 'The Physics of Roller Coasters'])
  assert.equal(parseChannelResponse('{"name":"","topics":[]}'), null)
  assert.equal(parseChannelResponse('no json'), null)
})

test('channel agent: picks a genre from the topic when none is given', () => {
  const p = channelPrompt({ about: 'Channel about famous heists' })
  assert.ok(!/^Genre:/m.test(p))
  assert.match(p, /genre: the format that fits best/)
  assert.equal(parseChannelResponse('{"name":"Vault Files","genre":"Mystery","topics":["The heist that fooled everyone","How the Antwerp vault was emptied"]}').genre, 'mystery')
  assert.equal(parseChannelResponse('{"name":"Vault Files","genre":"cooking","topics":["The heist that fooled everyone","How the Antwerp vault was emptied"]}').genre, '')
  assert.match(channelPrompt({ genre: 'History', about: 'x' }), /HISTORY: every video is about a real event/)
})

test('the picked type bends the same idea: kids, history and storytelling each get their own brief', () => {
  const kids = channelPrompt({ genre: 'kids', about: 'channel about scams' })
  assert.match(kids, /KIDS: the audience is children/)
  assert.match(kids, /nothing scary, violent or adult/)
  assert.match(channelPrompt({ genre: 'History', about: 'channel about scams' }), /HISTORY: every video is about a real event/)
  assert.match(channelPrompt({ genre: 'storytelling', about: 'channel about scams' }), /ONE true story/)
  // A type we have no brief for is still passed on as it was.
  assert.match(channelPrompt({ genre: 'Cooking', about: 'x y z' }), /^Genre: Cooking\.$/m)
})

test('new ideas avoid the episodes and ideas already there, and a stuck model is not waited for forever', async () => {
  const { runChannelAgent, cleanAvoid, MODEL_WAIT_MS } = await import('../lib/channel-agent.js')
  const avoid = ['Why Zeus Tortured Prometheus', 'Arachne: The Weaver Who Beat a Goddess']
  assert.match(channelPrompt({ about: 'Greek myths', avoid }), /different subject[\s\S]*- Why Zeus Tortured Prometheus\n- Arachne/)
  assert.doesNotMatch(channelPrompt({ about: 'Greek myths' }), /already have these titles/)
  assert.equal(cleanAvoid(Array.from({ length: 60 }, (_, i) => 'Title ' + i)).length, 24)
  assert.deepEqual(cleanAvoid('nope'), [])
  const calls = []
  const out = await runChannelAgent({
    genre: 'storytelling', about: 'Greek myths', avoid, falKey: 'k',
    fetchImpl: async (url, init) => {
      const body = JSON.parse(init.body)
      calls.push(body.model)
      assert.ok(init.signal instanceof AbortSignal)
      if (calls.length === 1) throw new DOMException('timed out', 'TimeoutError')
      return new Response(JSON.stringify({ output: JSON.stringify({ name: 'Mythic Tales', genre: 'storytelling', topics: ['Why Zeus Tortured Prometheus', 'How Orpheus Lost His Wife', 'The King Who Turned Everything to Gold', 'How Icarus Fell From the Sky'] }) }))
    },
  })
  assert.equal(new Set(calls).size, 2)
  assert.deepEqual(out.topics, ['How Orpheus Lost His Wife', 'The King Who Turned Everything to Gold', 'How Icarus Fell From the Sky'])
  assert.ok(MODEL_WAIT_MS * 2 < 60000)
})
