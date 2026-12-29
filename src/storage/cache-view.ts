import { hasHistory, type StudyData } from './study-data.ts'
import { esc } from '../ui/ui.ts'
export function size(bytes: number) {
  const unit = bytes ? Math.min(3, Math.floor(Math.log10(bytes) / 3)) : 0
  return (
    (bytes / 1000 ** unit).toLocaleString('ko-KR', { maximumFractionDigits: 2 }) +
    ' ' +
    ['B', 'KB', 'MB', 'GB'][unit]
  )
}

export interface StorageRow {
  id: string
  title: string
  description: string
  bytes: number
  color: string
  disabled?: boolean
  unavailable?: boolean
}
export interface ModelRow extends StorageRow {
  voice: boolean
  remove: () => Promise<void>
}
export function storageRows(
  study: StudyData | null,
  models: ModelRow[] | null,
  settings: number | null,
): StorageRow[] {
  const files = study?.answers.filter((a) => a.blob) ?? []
  const history = study?.answers.filter((a) => !a.blob || hasHistory(a)) ?? []
  const sessions = study?.sessions ?? []
  const textBytes =
    history.reduce((sum, { blob, ...entry }) => sum + new Blob([JSON.stringify(entry)]).size, 0) +
    sessions.reduce((sum, s) => sum + new Blob([JSON.stringify(s)]).size, 0)
  return [
    {
      id: 'audio',
      title: '녹음 파일',
      description: study ? `직접 녹음하거나 불러온 음성 · ${files.length}개` : '조회 불가',
      color: '#ef654d',
      bytes: files.reduce((sum, a) => sum + a.blob!.size, 0),
      unavailable: !study,
      disabled: !files.length,
    },
    {
      id: 'history',
      title: '학습 기록',
      description: study
        ? `답변 ${history.length}개 · 실전 ${sessions.length}회 · 전사 및 채점 포함`
        : '조회 불가',
      color: '#326ac4',
      bytes: textBytes,
      unavailable: !study,
      disabled: !history.length && !sessions.length,
    },
    ...(models?.length
      ? [...models].sort((a, b) => Number(b.voice) - Number(a.voice) || b.bytes - a.bytes)
      : [
          {
            id: 'models',
            title: '모델 캐시',
            description: models ? '저장된 모델이 없습니다.' : '조회 불가',
            bytes: 0,
            color: '#19b592',
            disabled: true,
            unavailable: !models,
          },
        ]),
    {
      id: 'settings',
      title: '앱 설정',
      description: settings === null ? '조회 불가' : 'AI 연결과 저장된 API 키 · 전사, 채점, 읽기 및 오디오 장치 설정',
      bytes: settings ?? 0,
      color: '#7958b7',
      unavailable: settings === null,
      disabled: !settings,
    },
  ]
}
export function summary(items: StorageRow[]) {
  const total = items.reduce((sum, item) => sum + item.bytes, 0)
  const segments = [],
    labels = [],
    rows = []
  for (const item of items) {
    const ratio = total ? (item.bytes * 100) / total : 0
    const percent = ratio > 0 && ratio < 0.1 ? '&lt;0.1%' : +ratio.toFixed(1) + '%'
    const title = esc(item.title)
    const label = title + ' · ' + size(item.bytes) + ' · ' + percent
    const dot = `<i style="background:${item.color}"></i>`
    if (item.bytes) {
      segments.push(
        `<span style="background:${item.color};width:${ratio}%" data-tip="${label}" tabindex="0" aria-label="${label}"></span>`,
      )
      labels.push(`<span title="${label}">${dot}${title}</span>`)
    }
    rows.push(`<label class="cache-row"><input type="checkbox" name="${esc(item.id)}" ${item.disabled ? 'disabled' : ''}>
     <span><strong>${dot}${title}</strong><small>${esc(item.description)}</small></span>
     <span class="cache-size">${item.unavailable ? '—' : size(item.bytes) + '<small>' + percent + '</small>'}</span></label>`)
  }
  return `<div class="cache-heading"><strong>${items.some((i) => i.unavailable) ? '확인된 용량' : '총'} ${size(total)}</strong></div>
 <div class="cache-bar">${segments.join('')}</div>
 <div class="cache-labels">${labels.join('')}</div>
 <div class="storage-actions"><label><input type="checkbox" name="all">전체 선택</label><small aria-live="polite"></small><button class="danger outline" type="button" aria-haspopup="dialog" disabled>선택 항목 삭제</button></div>
 <div class="storage-rows">${rows.join('')}</div>`
}
