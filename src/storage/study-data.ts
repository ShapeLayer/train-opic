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
