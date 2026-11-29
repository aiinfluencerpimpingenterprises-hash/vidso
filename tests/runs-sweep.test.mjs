import test from 'node:test'
import assert from 'node:assert/strict'
import { sweepPlan } from '../lib/runs-api.js'

const NOW = 10_000_000

test('the minute job restarts paused and quiet videos, and leaves working ones alone', () => {
  const active = { paused: NOW - 60000, quiet: NOW - 600000, busy: NOW - 60000 }
  const runs = {
    paused: { status: 'running', nudge: true, updated: NOW - 1000 },
    quiet: { status: 'running', updated: NOW - 80000 },
    busy: { status: 'running', updated: NOW - 5000 },
  }
  const { restart, keep } = sweepPlan(active, runs, NOW)
  assert.deepEqual(restart.sort(), ['paused', 'quiet'])
  assert.deepEqual(Object.keys(keep).sort(), ['busy', 'paused', 'quiet'])
})

test('finished, failed, missing and very old videos are forgotten, not restarted', () => {
  const active = { done: NOW - 1000, failed: NOW - 1000, gone: NOW - 1000, ancient: NOW - 7 * 3600 * 1000 }
  const runs = { done: { status: 'done' }, failed: { status: 'error' }, gone: null, ancient: { status: 'running', updated: 0 } }
  const { restart, keep } = sweepPlan(active, runs, NOW)
  assert.deepEqual(restart, [])
  assert.deepEqual(keep, {})
})
