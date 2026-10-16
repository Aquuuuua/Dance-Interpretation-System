import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBeatGrid } from './beatGrid.js'

const clip = (overrides = {}) => ({ bpm: 120, srcStart: 0, srcEnd: 8, start: 0, rate: 1,
  beatsPerBar: 4, beatUnit: 4, beatOffset: 0, ...overrides })

test('4/4 bars and individual beats', () => {
  const grid = buildBeatGrid(clip())
  assert.deepEqual(grid.bars.map(b => b.start), [0, 2, 4, 6])
  assert.deepEqual(grid.beats.slice(0, 3), [0.5, 1, 1.5])
})
test('spliced clips use independent tempos and leave gaps empty', () => {
  const first = buildBeatGrid(clip({ srcEnd: 4 }))
  const second = buildBeatGrid(clip({ bpm: 60, start: 6, srcEnd: 8 }))
  assert.equal(first.bars.at(-1).end, 4)
  assert.deepEqual(second.bars.map(b => b.start), [6, 10])
})
test('trim and move retain source downbeat phase', () => {
  const grid = buildBeatGrid(clip({ srcStart: 1, srcEnd: 5, start: 10, beatOffset: 0.25 }))
  assert.equal(grid.bars[0].start, 10)
  assert.equal(grid.bars[0].strong, false)
  assert.equal(grid.bars[1].start, 11.25)
})
test('split preserves phase and playback rate scales spacing', () => {
  const grid = buildBeatGrid(clip({ srcStart: 3, start: 3, rate: 2 }))
  assert.equal(grid.bars[1].start, 3.5)
  assert.equal(grid.bars[2].start, 4.5)
})
test('3/4 and 6/8 use explicit quarter-note BPM', () => {
  assert.equal(buildBeatGrid(clip({ beatsPerBar: 3 })).bars[1].start, 1.5)
  const compound = buildBeatGrid(clip({ beatsPerBar: 6, beatUnit: 8 }))
  assert.equal(compound.bars[1].start, 1.5)
  assert.equal(compound.beats[0], 0.25)
})
test('zoomed out grid is bounded and invalid metadata is ignored', () => {
  const grid = buildBeatGrid(clip({ srcEnd: 3600 }), 0.2)
  assert.ok(grid.bars.length <= 61)
  assert.equal(grid.beats.length, 0)
  assert.equal(buildBeatGrid(clip({ bpm: 0 })).bars.length, 0)
})
