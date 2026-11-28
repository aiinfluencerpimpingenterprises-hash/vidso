import test from 'node:test'
import assert from 'node:assert/strict'
import { rememberMediaCharge, releaseReplacedMedia } from '../lib/gate-run.js'

test('a short narration that is re-recorded gives its credits back once, only to its owner', async () => {
  const me = { id: 'user-replace-1', email: 'a@example.com' }
  const other = { id: 'user-replace-2', email: 'b@example.com' }
  await rememberMediaCharge(me, { jobId: 'job-short-1' }, 12, 3)
  assert.deepEqual((await releaseReplacedMedia(other, ['job-short-1'])).credits, 0)
  const first = await releaseReplacedMedia(me, ['job-short-1', 'job-short-1', 'not a job!'])
  assert.equal(first.credits, 12)
  assert.equal((await releaseReplacedMedia(me, ['job-short-1'])).credits, 0)
  assert.equal((await releaseReplacedMedia(me, ['never-charged'])).credits, 0)
})
