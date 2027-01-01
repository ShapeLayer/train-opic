import { portableSettings, type BackupSettings } from './backup-settings.ts'
import { isAnswerLevel } from '../analysis/assessment.ts'
import { hasHistory, retained, type Answer, type Session, type StudyData } from './study-data.ts'
import type { Metrics, Span } from '../analysis/timing.ts'

// A length-prefixed UTF-8 manifest followed by the original audio in answer order.
// No base64 conversion or whole-recording array buffers are needed.
const magic = 'OPIC-1\n'
const prefixSize = magic.length + 4
const maxMetadata = 128 * 1024 * 1024
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('올바른 학습 기록 백업 파일이 아닙니다.')
}
export interface Backup extends StudyData {
  settings?: BackupSettings
  bookmarks?: number[]
}
export function selectedStudy(data: StudyData, audio: boolean, history: boolean): StudyData {
  const referenced = new Set(history ? data.sessions.flatMap((s) => s.dates) : [])
  return {
    answers: data.answers
      .map(
        (a) =>
          retained(a, { audio: !audio, history: !history }) ??
          (referenced.has(a.date) ? { id: a.id, date: a.date, text: '' } : null),
      )
      .filter((a): a is Answer => a !== null),
    sessions: history ? data.sessions : [],
  }
}
export function packStudy(data: Backup) {
  const parts: Blob[] = []
  const answers = data.answers.map(({ blob, ...answer }) => {
    if (!blob) return answer
    parts.push(blob)
    return {
      ...answer,
      audio: { size: blob.size, type: blob.type, name: blob instanceof File ? blob.name : undefined },
    }
  })
  const dates = new Set(answers.map((a) => a.date))
  // Deleting an individual recording can leave a missing response in an exam.
  const sessions = data.sessions.map((s) => ({
    ...s,
    dates: s.dates.map((d) => (d !== null && dates.has(d) ? d : null)),
  }))
  const manifest = new Blob([
    JSON.stringify({
      answers,
      sessions,
      bookmarks: data.bookmarks,
      settings: data.settings && portableSettings(data.settings),
    }),
  ])
  if (manifest.size > maxMetadata) throw Error('학습 기록의 텍스트가 너무 큽니다.')
  const length = new DataView(new ArrayBuffer(4))
  length.setUint32(0, manifest.size)
  return new Blob([magic, length, manifest, ...parts], { type: 'application/octet-stream' })
}
const positive = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
const span = (s: Span) => positive(s.start) && positive(s.end) && s.start <= s.end
function checkMetrics(m: Metrics) {
  check(positive(m.seconds))
  for (const [key, value] of Object.entries(m)) {
    if (key === 'timeline') continue
    check(key === 'lowSignal' ? typeof value === 'boolean' : value === null || positive(value))
  }
  const t = m.timeline
  if (t === undefined) return
  check([t.first, t.last, t.activeWpm].every((n) => n === null || positive(n)) && positive(t.timed))
  check(
    Array.isArray(t.tokens) &&
      t.tokens.every(
        (x) =>
          typeof x.word === 'string' &&
          (!x.timing || span(x.timing)) &&
          (!x.filler || ['sound', 'phrase'].includes(x.filler)),
      ),
  )
  check(Array.isArray(t.pauses) && t.pauses.every(span))
  check(
    Array.isArray(t.windows) &&
      t.windows.length < 65536 &&
      t.windows.every((w) => span(w) && positive(w.wpm)),
  )
  check(
    Array.isArray(t.markers) &&
      t.markers.every(
        (x) =>
          ['sound', 'phrase', 'repeat'].includes(x.kind) &&
          Number.isInteger(x.index) &&
          x.index >= 0 &&
          Number.isInteger(x.length) &&
          x.length > 0 &&
          x.index + x.length <= t.tokens.length,
      ),
  )
}
function checkRow(row: Answer | Session, seen: Set<number>) {
  check(Number.isSafeInteger(row.date) && row.date > 0 && row.date <= 8640000000000000 && !seen.has(row.date))
  seen.add(row.date)
  check([row.feedback, row.assessedBy].every((s) => s === undefined || typeof s === 'string'))
  check(row.level === undefined || (row.feedback && isAnswerLevel(row.level)))
}
interface StoredAnswer extends Answer {
  audio?: { size: number; type: string; name?: string }
}
export async function unpackStudy(file: Blob, questionCount: number): Promise<Backup> {
  const prefix = await file.slice(0, prefixSize).arrayBuffer()
  check(prefix.byteLength === prefixSize && new TextDecoder().decode(prefix.slice(0, magic.length)) === magic)
  const size = new DataView(prefix).getUint32(magic.length)
  let offset = prefixSize + size
  check(size <= maxMetadata && offset <= file.size)
  const data = JSON.parse(await file.slice(prefixSize, offset).text()) as {
    settings?: BackupSettings
    bookmarks?: number[]
    answers: StoredAnswer[]
    sessions: Session[]
  }
  check(Array.isArray(data.answers) && Array.isArray(data.sessions))
  const validId = (id: number) => Number.isInteger(id) && id >= 0 && id < questionCount
  const seen = new Set<number>()
  const byDate = new Map<number, number>()
  const answers = data.answers.map(({ audio, ...a }) => {
    checkRow(a, seen)
    check(
      Object.keys(a).every((k) =>
        [
          'id',
          'date',
          'seconds',
          'text',
          'original',
          'sttModel',
          'metrics',
          'feedback',
          'assessedBy',
          'level',
        ].includes(k),
      ),
    )
    check(validId(a.id) && typeof a.text === 'string' && a.blob === undefined)
    check([a.original, a.sttModel].every((x) => x === undefined || typeof x === 'string'))
    check(a.seconds === undefined || positive(a.seconds))
    if (a.metrics !== undefined) checkMetrics(a.metrics)
    byDate.set(a.date, a.id)
    if (audio !== undefined) {
      const { size, type, name } = audio
      check(Number.isSafeInteger(size) && size > 0 && offset + size <= file.size)
      check(
        typeof type === 'string' && type.length <= 256 && (name === undefined || typeof name === 'string'),
      )
      const mime = /^audio\/[a-z0-9.+-]+(?:;[a-z0-9 =,."_-]+)?$/i.test(type)
        ? type
        : 'application/octet-stream'
      const blob = file.slice(offset, offset + size, mime)
      a.blob = name ? new File([blob], name, { type: mime }) : blob
      offset += size
    }
    return a
  })
  check(offset === file.size)
  seen.clear()
  for (const s of data.sessions) {
    checkRow(s, seen)
    check(Object.keys(s).every((k) => ['date', 'ids', 'dates', 'feedback', 'assessedBy', 'level'].includes(k)))
    check(Array.isArray(s.ids) && s.ids.length > 0 && s.ids.every(validId))
    check(
      Array.isArray(s.dates) &&
        s.dates.length === s.ids.length &&
        s.dates.every((d, i) => d === null || byDate.get(d) === s.ids[i]),
    )
  }
  const backup: Backup = { answers, sessions: data.sessions }
  if (data.bookmarks !== undefined) {
    check(Array.isArray(data.bookmarks) && data.bookmarks.every(validId))
    backup.bookmarks = [...new Set(data.bookmarks)]
  }
  if (data.settings !== undefined) backup.settings = portableSettings(data.settings)
  return backup
}

// A recording and its written review can arrive in separate files.
// Never erase the other part just because it was omitted from the backup.
export function mergeAnswer(current: Answer, incoming: Answer, overwrite: boolean): Answer | null {
  const takeAudio = !!incoming.blob && (overwrite || !current.blob)
  const takeText = hasHistory(incoming) && (overwrite || !hasHistory(current))
  if (!takeAudio && !takeText) return null
  const content = takeText ? incoming : current
  const audio = takeAudio ? incoming : current
  return audio.blob ? { ...content, blob: audio.blob, seconds: audio.seconds } : content
}

// Check conflicts and add both kinds of records in one transaction, including
// changes made by another tab while the file picker was open.
export function mergeStudy(db: IDBDatabase, data: StudyData, overwrite = false): Promise<StudyData> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['answers', 'sessions'], 'readwrite')
    const a = tx.objectStore('answers'),
      s = tx.objectStore('sessions')
    const existing = a.getAll() as IDBRequest<Answer[]>
    const runs = s.getAll() as IDBRequest<Session[]>
    const added: StudyData = { answers: [], sessions: [] }
    tx.onabort = () => reject(tx.error ?? Error('기록을 추가하지 못했습니다.'))
    tx.oncomplete = () => resolve(added)
    runs.onsuccess = () => {
      const answers = new Map(existing.result.map((x) => [x.date, x]))
      const sessions = new Map(runs.result.map((x) => [x.date, x.ids]))
      for (const row of data.answers) {
        const existingAnswer = answers.get(row.date)
        if (existingAnswer && existingAnswer.id !== row.id) return tx.abort()
        const next = existingAnswer ? mergeAnswer(existingAnswer, row, overwrite) : row
        if (!next) continue
        a.put(next)
        added.answers.push(next)
      }
      for (const session of data.sessions) {
        const existingIds = sessions.get(session.date)
        if (existingIds) {
          if (!overwrite) continue
          if (existingIds.length !== session.ids.length || existingIds.some((id, i) => id !== session.ids[i]))
            return tx.abort()
        }
        s.put(session)
        added.sessions.push(session)
      }
    }
  })
}
