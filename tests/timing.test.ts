import assert from 'node:assert/strict'
import test from 'node:test'
import { measure, readWords, observations } from '../src/analysis/timing.ts'
import { entry, report, rubric } from '../src/analysis/assessment.ts'

test('Word adapters respect provider units, missing end times and segment boundaries', () => {
  const word = { word: 'Hi', start: 0.1, end: 0.3 }
  for (const raw of [
    { words: [word] },
    {
      words: [
        { type: 'word', text: 'Hi', start: 0.1, end: 0.3 },
        { type: 'audio_event', text: 'noise', start: 0.4, end: 0.8 },
      ],
    },
    { results: { channels: [{ alternatives: [{ words: [word] }] }] } },
    { NBest: [{ Words: [{ Word: 'Hi', Offset: 1000000, Duration: 2000000 }] }] },
    { segments: [{ words: [word] }] },
  ])
    assert.deepEqual(readWords(raw), [word])
  assert.deepEqual(readWords({ segments: [{ text: 'a phrase', start: 0, end: 3 }] }), [])
  assert.deepEqual(
    readWords({
      words: [
        { word: 'Hi', start: 0.1, end: null },
        { word: 'two words', start: 3, end: 4 },
      ],
    }),
    [],
  )
})

test('Quiet intervals are measured from PCM and matched to the original words', () => {
  const pcm = new Float32Array(16 * 16000)
  pcm.fill(0.1, 16000, 3 * 16000)
  pcm.fill(0.1, 4 * 16000, 15 * 16000)
  const text = 'Well, um, I I like it. You know, actually I swim very well.'
  const raw = text
    .split(' ')
    .map((word, i) => ({ word, start: i < 2 ? 1 + i : i + 2, end: i < 2 ? 1.6 + i : i + 2.6 }))
  const m = measure(pcm, text, raw)
  const t = m.timeline!
  assert.equal(t.first, 1)
  assert.equal(t.last, 15)
  assert.equal(t.timed, 13)
  assert.deepEqual(t.pauses, [{ start: 3, end: 4 }])
  assert.equal(m.wordsPerMinute, 56)
  assert.equal(t.activeWpm, 60)
  assert.deepEqual(
    t.windows.map((w) => w.wpm),
    [54, 60],
  )
  assert.deepEqual(
    t.markers.map((m) => m.kind),
    ['phrase', 'sound', 'repeat', 'phrase', 'phrase'],
  )
  const o = observations(m, false)
  assert.ok('examples' in o)
  assert.equal(o.examples[1].start, 2)
  assert.equal(o.examples[1].end, 2.6)
  assert.equal(o.longestQuiet[0].beforeWord, 3)
  assert.ok(!('timeline' in o))
  const item = entry({ en: 'Test', type: '일상' }, { original: text, text, metrics: m }, 1)
  assert.match(report(JSON.stringify({ fluency: '흐름 확인' }), [item], false, false), /흐름 확인/)
  assert.match(rubric, /기계적으로 가감점하지 않는다/)
})
test('Do not infer timestamps for omitted words, edited answers, or long unmatched passages', () => {
  const pcm = new Float32Array(16000 * 10).fill(0.2)
  const text = 'I um like coffee.'
  const metrics = measure(pcm, text, [
    { word: 'I', start: 0, end: 0.5 },
    { word: 'like', start: 2, end: 3 },
    { word: 'coffee', start: 13, end: 14 },
  ])
  assert.deepEqual(
    metrics.timeline?.tokens.map((t) => t.timing?.start),
    [0, undefined, 2, undefined],
  )
  assert.deepEqual(metrics.timeline?.windows, [])
  assert.equal(
    entry({ en: 'Test', type: '일상' }, { original: text, text: 'new answer', metrics }, 1).observations,
    undefined,
  )
  assert.equal(measure(pcm, 'Do you know how well I like this?').timeline?.markers.length, 0)
  assert.equal(measure(pcm, text).timeline?.timed, 0)
})
