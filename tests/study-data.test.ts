import test from 'node:test'
import assert from 'node:assert/strict'
import { clearFeedback, feedbackStatus, retained, hasHistory } from '../src/storage/study-data.ts'
const audio = { id: 2, date: 5, blob: new Blob(['audio']), seconds: 12, text: '' }
const history = {
  id: 2,
  date: 5,
  seconds: 12,
  text: 'edit',
  original: 'original',
  feedback: 'feedback',
  metrics: { seconds: 12 },
  sttModel: 'tiny',
}
const both = { ...audio, ...history }
test('Study history labels include valid stored levels and disappear when grading is cleared', () => {
  const answer = { ...history, assessedBy: 'model', level: 'IH' as const }
  assert.equal(feedbackStatus(answer, '채점 완료'), '채점 완료(IH)')
  assert.equal(feedbackStatus(history, '채점 완료'), '채점 완료')
  assert.equal(feedbackStatus({ ...answer, level: '보류' as typeof answer.level }, '채점 완료'), '채점 완료')
  clearFeedback(answer)
  assert.equal(feedbackStatus(answer, '채점 완료'), '')
  assert.equal(answer.level, undefined)
  assert.equal(answer.assessedBy, undefined)
})
test('Deleting audio keeps written answers, analysis and grading but drops audio-only rows', () => {
  const remove = { audio: true, history: false }
  assert.deepEqual(retained(both, remove), history)
  assert.equal(retained(audio, remove), null)
  assert.equal(retained(history, remove), history)
  assert.equal(hasHistory(audio), false)
  assert.equal(hasHistory(both), true)
})
test('Deleting history retains only replayable recordings and their metadata', () => {
  const remove = { audio: false, history: true }
  assert.deepEqual(retained(both, remove), audio)
  assert.equal(retained(history, remove), null)
  assert.equal(retained(both, { audio: true, history: true }), null)
  assert.equal(retained(both, { audio: false, history: false }), both)
})
