import { test } from 'node:test'
import assert from 'node:assert/strict'
import { starPrompt } from '../src/study/star.ts'
import { targets } from '../src/study/protocol.ts'

test('pointing stays open while drawing asks for a lift on either star route', () => {
  for (const reverse of [true, false]) {
    for (const route of ['across', 'diagonal']) {
      const trial = { cue: 'point', route, reverse, frames: [], keys: null }
      const { start, end } = targets(trial)
      trial.frames.push({ ...start, pinch: false })
      assert.equal(starPrompt(trial), undefined)
      trial.frames.push({ ...end, pinch: false })
      assert.equal(starPrompt(trial), 'stayOpen')
      trial.cue = 'line'
      assert.equal(starPrompt(trial), 'missed')
      trial.frames.push({ ...end, pinch: true })
      assert.equal(starPrompt(trial), 'releaseStar')
      trial.frames.push({ ...end, pinch: null })
      assert.equal(starPrompt(trial), undefined)
      trial.frames.push({ ...end, pinch: false })
      assert.equal(starPrompt(trial), 'lifted')
    }
  }
})

test('bonus star prompts follow Space independently', () => {
  const trial = { cue: 'line', route: 'across', reverse: false, keys: [[1, true]] }
  trial.frames = [{ ...targets(trial).end, pinch: null }]
  assert.equal(starPrompt(trial), 'releaseStar')
  trial.keys.push([200, false])
  assert.equal(starPrompt(trial), 'lifted')
})
