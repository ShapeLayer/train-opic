import icons from './icons.ts'
import type { Question } from '../questions/questions.ts'
import { t } from './locale.ts'

export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
export const pad = (n: number) => String(n).padStart(2, '0')
export const icon = (name: string, size = 18) =>
  name
    ? `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${icons[name as keyof typeof icons]}</svg>`
    : ''
export const privacyNote = () => `<p class="privacy-note">${t('AI 연결 정보는 이 브라우저에 저장됩니다.')} <a href="./index.html#privacy">${t('자세히 보기')}${icon('arrow-right', 14)}</a></p>`
export const btn = (id: string, i: string, label = '', cls = '', attrs = '') =>
  `<button data-action="${id}" class="${cls}" ${attrs}>${icon(i)}${t(label)}</button>`
export const options = (values: string[], value: string) =>
  values.map((v) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(t(v))}</option>`).join('')
export const tabs = [
  ['practice', 'mic', '연습'],
  ['bank', 'library', '문제은행'],
  ['exam', 'headphones', '실전 모드'],
  ['history', 'history', '학습 기록'],
]
export const header = (page: string, label = '번호, 주제, 질문 검색') => `
  <nav class="ss-tabs">${tabs.map(([id, i, t]) => btn(id, i, t, 'ss-tabs__tab', page === id ? 'data-on aria-current="page"' : '')).join('')}</nav>
  ${page === 'practice' ? btn('picker', 'search', '<span>' + esc(t(label)) + '</span><kbd>/</kbd>', 'quick-search', `aria-label="${t('문제 검색')}" aria-haspopup="dialog" aria-keyshortcuts="/"`) : ''}
  <studio-notifications></studio-notifications>
  ${btn('keylock', '', '', 'key-lock', 'type="button" hidden')}
  ${btn('settings', 'settings', '<span>' + t('설정') + '</span>', 'gear', `aria-label="${t('설정')}"`)}`
export const questionCard = (q: Question, translation: boolean, speed: number) => `
  <div class="tags"><strong>Q${pad(q.id + 1)}</strong><span>${esc(t(q.topic))}</span><span>${esc(t(q.type))}</span></div>
  <h1 lang="en">${q.en}</h1>
  <p id="translation" ${translation ? '' : 'hidden'} lang="ko">${q.ko}</p>
  <div class="listen">${btn('listen', 'volume-2', '질문 듣기', 'sound')}
  <select aria-label="${t('읽기 속도')}" id="speed">${options(['0.75×', '1×', '1.25×', '1.5×'], speed + '×')}</select>
  ${btn('translate', 'languages', translation ? '해석 숨기기' : '해석 보기')}</div>`
export function wave() {
  return (
    '<div class="wave">' +
    Array.from(
      { length: 54 },
      (_, j) =>
        `<i style="height:${4 + Math.round((0.3 + 0.7 * Math.abs(Math.sin(j * 0.21))) * Math.abs(Math.sin(j * 2.24)) * 35)}px;animation-delay:-${j * 0.13}s"></i>`,
    ).join('') +
    '</div>'
  )
}
export const choice = (value: string, title: string, sub: string, checked: boolean) =>
  `<label class="method"><input type="radio" name="method" value="${esc(value)}" ${checked ? 'checked' : ''}><span><strong>${esc(t(title))}</strong><small>${esc(t(sub))}</small></span></label>`
