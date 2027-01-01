import { isAnswerLevel, type AnswerLevel, type Transcript } from '../analysis/assessment.ts'
export interface Feedback {
  feedback?: string
  assessedBy?: string
  level?: AnswerLevel
}
export interface Answer extends Transcript, Feedback {
  id: number
  date: number
  seconds?: number
  blob?: Blob
  sttModel?: string
}
export interface Session extends Feedback {
  date: number
  ids: number[]
  dates: (number | null)[]
}

export interface Removal {
  audio: boolean
  history: boolean
}
export interface StudyData {
  answers: Answer[]
  sessions: Session[]
}
export interface StudySnapshot {
  row: Answer | Session
  fingerprint: string
}
export function studySnapshot(row: Answer | Session): StudySnapshot {
  // IndexedDB returns a new Blob object on each read. Compare its stored metadata with the record.
  const fingerprint = JSON.stringify('ids' in row ? row : {
    ...row,
    blob: row.blob && [row.blob.type, row.blob.size,
      row.blob instanceof File ? [row.blob.name, row.blob.lastModified] : null],
  })
  return { row, fingerprint }
}

export function commitStudyResult(
  db: IDBDatabase,
  sources: StudySnapshot[],
  result: Answer | Session,
  current: () => boolean,
  invalidateAnswer: boolean,
  signal: AbortSignal,
): Promise<{ saved: boolean; invalidated: number[] }> {
  if (signal.aborted) return Promise.resolve({ saved: false, invalidated: [] })
  return new Promise((resolve, reject) => {
    const table = (row: Answer | Session) => 'ids' in row ? 'sessions' : 'answers'
    const tx = db.transaction(['answers', 'sessions'], 'readwrite')
    const checks = sources.map(({ row }) =>
      tx.objectStore(table(row)).get(row.date) as IDBRequest<Answer | Session | undefined>,
    )
    const affected = invalidateAnswer
      ? tx.objectStore('sessions').getAll() as IDBRequest<Session[]>
      : undefined
    const invalidated: number[] = []
    let saved = false
    let waiting = checks.length + (affected ? 1 : 0)
    const ready = () => {
      if (--waiting || !current() || !checks.every(({ result: row }, i) =>
        row && studySnapshot(row).fingerprint === sources[i].fingerprint,
      )) return
      tx.objectStore(table(result)).put(result)
      for (const session of affected?.result ?? []) {
        if (!session.feedback || !session.dates.includes(result.date)) continue
        clearFeedback(session)
        tx.objectStore('sessions').put(session)
        invalidated.push(session.date)
      }
      saved = true
    }
    for (const request of checks) request.onsuccess = ready
    if (affected) affected.onsuccess = ready
    const abort = () => {
      try {
        tx.abort()
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error
      }
    }
    signal.addEventListener('abort', abort, { once: true })
    tx.oncomplete = () => {
      signal.removeEventListener('abort', abort)
      resolve({ saved, invalidated })
    }
    tx.onabort = () => {
      signal.removeEventListener('abort', abort)
      if (signal.aborted) resolve({ saved: false, invalidated: [] })
      else reject(tx.error ?? Error('작업 결과를 저장하지 못했습니다.'))
    }
  })
}
export function feedbackStatus(result: Feedback, label: string) {
  return result.feedback ? label + (isAnswerLevel(result.level) ? '(' + result.level + ')' : '') : ''
}
export function clearFeedback(result: Feedback) {
  delete result.feedback
  delete result.assessedBy
  delete result.level
}
export function hasHistory(answer: Answer) {
  return !!(
    answer.text ||
    answer.original ||
    answer.feedback ||
    answer.metrics ||
    answer.sttModel ||
    answer.assessedBy
  )
}
export function retained(answer: Answer, remove: Removal): Answer | null {
  if (remove.history) {
    if (remove.audio || !answer.blob) return null
    const { id, date, blob, seconds } = answer
    return { id, date, blob, seconds, text: '' }
  }
  if (!remove.audio || !answer.blob) return answer
  if (!hasHistory(answer)) return null
  const { blob, ...rest } = answer
  return rest
}

// Read and edit both stores in one transaction. Never reinsert a stale copy from the UI.
export function changeStudyData(db: IDBDatabase, remove?: Removal): Promise<StudyData> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['answers', 'sessions'], remove ? 'readwrite' : 'readonly')
    const answers = tx.objectStore('answers')
    const sessions = tx.objectStore('sessions')
    const rows = answers.getAll() as IDBRequest<Answer[]>
    const runs = sessions.getAll() as IDBRequest<Session[]>
    const result: StudyData = { answers: [], sessions: [] }
    runs.onsuccess = () => {
      const removed = new Set<number>()
      for (const row of rows.result) {
        const next = remove ? retained(row, remove) : row
        if (!next) {
          answers.delete(row.date)
          removed.add(row.date)
        } else {
          if (next !== row) answers.put(next)
          result.answers.push(next)
        }
      }
      if (remove?.history) sessions.clear()
      else
        for (const run of runs.result) {
          if (run.dates.some((d) => d !== null && removed.has(d))) {
            run.dates = run.dates.map((d) => (d !== null && removed.has(d) ? null : d))
            sessions.put(run)
          }
          result.sessions.push(run)
        }
    }
    tx.oncomplete = () => resolve({ answers: result.answers.reverse(), sessions: result.sessions.reverse() })
    tx.onabort = () => reject(tx.error)
  })
}
