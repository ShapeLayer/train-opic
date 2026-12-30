import { modelTitle } from './model-storage.ts'

export interface Download {
  id: string
  title: string
  status: string
  percent?: number
  state: 'active' | 'complete' | 'error'
}

const entries = new Map<string, Download>()
export const downloads: ReadonlyMap<string, Download> = entries
export const downloadEvents = new EventTarget()

export function updateDownload(id: string, status: string, percent?: number) {
  const last = entries.get(id)
  if (last?.state === 'active' && last.status === status && last.percent === percent) return
  entries.set(id, { id, title: modelTitle(id), status, percent, state: 'active' })
  downloadEvents.dispatchEvent(new Event('change'))
}

export function finishDownload(id: string, error?: string) {
  const entry = entries.get(id)
  if (entry?.state !== 'active') return
  entry.state = error ? 'error' : 'complete'
  entry.status = error || '다운로드 완료'
  entry.percent = error ? undefined : 100
  downloadEvents.dispatchEvent(new Event('change'))
  downloadEvents.dispatchEvent(new Event('settled'))
}

export function dismissDownload(id: string) {
  if (entries.get(id)?.state === 'active') return
  if (entries.delete(id)) downloadEvents.dispatchEvent(new Event('change'))
}

export function voiceDownloading() {
  return ['kokoro', 'af_heart', 'am_michael'].some((id) => entries.get(id)?.state === 'active')
}
