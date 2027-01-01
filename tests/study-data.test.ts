import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearFeedback, commitStudyResult, feedbackStatus, retained, hasHistory, studySnapshot,
  type Answer, type Session,
} from '../src/storage/study-data.ts'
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

function studyDb(answers: Answer[], sessions: Session[] = []) {
  const tables = {
    answers: new Map(answers.map((row) => [row.date, row])),
    sessions: new Map(sessions.map((row) => [row.date, row])),
  }
  const db = {
    transaction() {
      const reads: (() => void)[] = []
      const writes: (() => void)[] = []
      const read = (result: unknown) => {
        const request = { result: structuredClone(result), onsuccess: () => {} }
        reads.push(() => request.onsuccess())
        return request
      }
      let aborted = false
      const tx = {
        objectStore(name: keyof typeof tables) {
          const rows: Map<number, Answer | Session> = tables[name]
          return {
            get: (date: number) => read(rows.get(date)),
            getAll: () => read([...rows.values()]),
            put: (row: Answer | Session) => writes.push(() => rows.set(row.date, structuredClone(row))),
          }
        },
        oncomplete: () => {},
        onabort: () => {},
        abort() {
          aborted = true
          tx.onabort()
        },
      }
      queueMicrotask(() => {
        if (aborted) return
        reads.forEach((run) => run())
        writes.forEach((run) => run())
        tx.oncomplete()
      })
      return tx
    },
  } as unknown as IDBDatabase
  return { db, ...tables }
}

test('Background transcription updates the original answer and clears grading for its session', async () => {
  const other = { ...history, date: 30 }
  const session = { date: 10, ids: [2], dates: [audio.date], feedback: 'previous' }
  const unrelated = { ...session, date: 31, dates: [other.date] }
  const { db, answers, sessions } = studyDb([audio, other], [session, unrelated])
  const result = { ...audio, text: 'new transcript' }
  const saved = await commitStudyResult(db, [studySnapshot(audio)], result, () => true, true, new AbortController().signal)
  assert.deepEqual(saved, { saved: true, invalidated: [session.date] })
  assert.equal(answers.get(audio.date)?.text, result.text)
  assert.deepEqual(answers.get(other.date), other)
  assert.equal(sessions.get(session.date)?.feedback, undefined)
  assert.deepEqual(sessions.get(unrelated.date), unrelated)
})

test('Background grading skips deleted or edited inputs', async () => {
  const session = { date: 10, ids: [2], dates: [history.date] }
  const edited = { ...history, text: 'a later edit' }
  for (const inputs of [[], [edited]]) {
    const { db, answers, sessions } = studyDb(inputs, [session])
    const signal = new AbortController().signal
    const individual = await commitStudyResult(db, [studySnapshot(history)], { ...history, feedback: 'new' }, () => true, false, signal)
    const combined = await commitStudyResult(db, [studySnapshot(session), studySnapshot(history)], { ...session, feedback: 'new' }, () => true, false, signal)
    assert.equal(individual.saved, false)
    assert.equal(combined.saved, false)
    assert.deepEqual([...answers.values()], inputs)
    assert.deepEqual(sessions.get(session.date), session)
  }
})

test('Cancelling a background result before the transaction finishes preserves the record', async () => {
  const { db, answers } = studyDb([history])
  const controller = new AbortController()
  const pending = commitStudyResult(db, [studySnapshot(history)], { ...history, feedback: 'new' }, () => true, false, controller.signal)
  controller.abort()
  assert.deepEqual(await pending, { saved: false, invalidated: [] })
  assert.deepEqual(answers.get(history.date), history)
})
