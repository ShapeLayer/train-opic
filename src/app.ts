import { currentLocale, isLocale, localeEvents, setLocale, t } from './ui/locale.ts'
import { recordingOptions, routeAudio } from './voice/audio-devices.ts'
import { size } from './storage/cache-view.ts'
import { showOverlay } from './ui/overlay.ts'
import { packStudy, unpackStudy, mergeStudy, selectedStudy, type Backup } from './storage/study-backup.ts'
import { prepareAI as promptForAI } from './settings/key-prompt.ts'
import type { Question } from './questions/questions.ts'
import type { Transcript } from './analysis/assessment.ts'
import type { Progress } from './ai/api.ts'
import { prepareWhisper } from './ai/local-speech.ts'
import { supportedKey } from './ai/key-storage.ts'
import type { Tab } from './settings/settings.ts'
import type { StudioMenu } from './ui/menu.ts'
import { playSpeech, stopSpeech, changeRate, prepareVoice } from './voice/player.ts'
import { entry, coverage, rubric, imBands, isAnswerLevel } from './analysis/assessment.ts'
import './ui/menu.ts'
import './ui/transcription-picker.ts'
import './ui/answer-player.ts'
import { catalog, topics, types, pageSize } from './questions/catalog.ts'
import { esc, pad, icon, btn, options, tabs, header, questionCard, wave } from './ui/ui.ts'
import { playlist, practiceFor } from './analysis/coaching.ts'
import { bank } from './questions/questions.ts'
import { connections } from './settings/settings.ts'
import { SpeechReview, quoteStart } from './analysis/timeline.ts'
import { assess, supportsAudioInput, transcribe, timeOriginal } from './ai/api.ts'
import { formats, routesFor } from './ai/connections.ts'
import { notifyError } from './ui/notifications.ts'
import {
  changeStudyData, clearFeedback, commitStudyResult, feedbackStatus, hasHistory, studySnapshot,
  type Feedback, type Answer, type Session, type StudySnapshot,
} from './storage/study-data.ts'
type ResponseRecord = Answer | null | undefined
type StudyTask = 'grade' | 'batchgrade' | 'transcribe' | 'batchstt' | 'retime'
interface StudyJob {
  id: number
  scope: string
  task: StudyTask
  title: string
  status: string
  controller: AbortController
  local: boolean
  started?: boolean
  percent?: number
}
const studyJobs = new Map<string, StudyJob>()
let jobSequence = 0
let studyQueue = Promise.resolve()
interface Exam {
  items: Question[]
  index: number
  answers: ResponseRecord[]
  plays: number
  end: number
  done?: boolean
  session?: Session
}
interface Controls {
  'studio-menu': StudioMenu
  'studio-header': HTMLElement & { connectedCallback(): void }
  '#search': HTMLInputElement
  '#includeAudio': HTMLInputElement
  '#length': HTMLSelectElement
  '#topic': HTMLSelectElement
  '#type': HTMLSelectElement
}
function $<K extends keyof Controls>(s: K): Controls[K]
function $<K extends keyof HTMLElementTagNameMap>(s: K): HTMLElementTagNameMap[K]
function $(s: `${string}[data-action="${string}"]`): HTMLButtonElement
function $(s: string): HTMLElement
function $(s: string) {
  return document.querySelector<HTMLElement>(s)!
}
const time = (s: number) => pad(Math.floor(s / 60)) + ':' + pad(Math.floor(s % 60))
const read = <T>(k: string, d: T): T => JSON.parse(localStorage.getItem('opic-' + k) || 'null') ?? d
const write = (k: string, v: unknown) => localStorage.setItem('opic-' + k, JSON.stringify(v))
const { config } = connections
const saved = read<number[]>('marks', [])
let page = 'practice',
  q = bank[read('id', 0)] || bank[0],
  panel = '',
  translation = false,
  speed = 1
let topic = '전체 주제',
  type = '전체 유형',
  onlySaved = false,
  search = '',
  records: Answer[] = [],
  record: ResponseRecord,
  objectURL: string | null,
  exam: Exam | null,
  recorder: MediaRecorder | null,
  pending = false
let previousFilters: {
  topic: string
  type: string
  search: string
  onlySaved: boolean
  answered: Set<number> | null
  listPage: number
} | null
let listPage = 0,
  answered: Set<number> | null = null
const queryBank = catalog()
const matches = () => queryBank(topic, type, search, onlySaved ? saved : null, answered)
const refreshAnswered = () => {
  answered = new Set(records.filter((r) => r.blob || r.text?.trim()).map((r) => r.id))
}
const reset = () => {
  listPage = 0
  answered = null
  topic = '전체 주제'
  type = '전체 유형'
  onlySaved = false
  search = ''
}
let sessions: Session[] = []
let database: Promise<IDBDatabase>
function db(method: 'getAll'): Promise<Answer[]>
function db(method: 'getAll', arg: undefined, table: 'sessions'): Promise<Session[]>
function db(method: 'put', arg: Answer): Promise<IDBValidKey>
function db(method: 'put', arg: Session, table: 'sessions'): Promise<IDBValidKey>
function db(method: 'delete', arg: number, table?: string): Promise<void>
async function db(method: 'put' | 'delete' | 'getAll', arg?: Answer | Session | number, table = 'answers') {
  const store = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = store.transaction(table, method === 'getAll' ? 'readonly' : 'readwrite')
    const bucket = tx.objectStore(table)
    const request =
      method === 'getAll'
        ? bucket.getAll()
        : method === 'delete'
          ? bucket.delete(Number(arg))
          : bucket.put(arg)
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('opic-studio', 2)
    r.onupgradeneeded = () => {
      for (const name of ['answers', 'sessions'])
        if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name, { keyPath: 'date' })
    }
    r.onblocked = () => notice('저장소 업데이트를 위해 열려 있는 다른 연습 탭을 닫아 주세요.')
    r.onsuccess = () => {
      r.result.onversionchange = () => r.result.close()
      resolve(r.result)
    }
    r.onerror = () => reject(r.error)
  })
  return database
}
function addAnswer(data: Pick<Answer, 'blob' | 'seconds'> = {}) {
  let date = Date.now()
  while (records.some((r) => r.date === date)) date++
  record = { id: q.id, date, text: '', ...data }
  records.unshift(record)
  return record
}
function save() {
  if (!record) return
  db('put', structuredClone(record)).catch(() =>
    notice('저장 공간을 확인하세요. 현재 기록은 새로고침하면 사라집니다.'),
  )
}
let toastTimer: number
function notice(msg: string) {
  const toast = $('#notice')
  toast.textContent = t(msg)
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (toast.textContent = ''), 5000)
}
function choose(next: Question, r?: ResponseRecord) {
  q = next
  record = r || records.find((x) => x.id === q.id)
  panel = r ? 'review' : ''
  translation = false
  page = 'practice'
  write('id', q.id)
}
function speak(text: string, target: HTMLButtonElement, voice = read('voice', 'instant')) {
  if (target.dataset.speaking) return stopSpeech()
  const test = target.dataset.action === 'listen' && exam && !exam.done ? exam : null
  if (test && test.plays >= 2) return
  $('audio')?.pause()
  const original = target.innerHTML
  const label = target.textContent
  target.setAttribute('aria-live', 'polite')
  target.setAttribute('aria-label', label + ' 중지')
  target.dataset.speaking = 'loading'
  playSpeech({
    text,
    voice,
    speed,
    onFallback(status) {
      notice(
        status === 'error'
          ? '음성 엔진을 준비하지 못해 브라우저 내장 음성을 사용합니다.'
          : '음성 엔진 다운로드 중입니다. 이번에는 브라우저 내장 음성을 임시로 사용합니다.',
      )
    },
    progress(status) {
      target.innerHTML = icon('square') + esc(status)
    },
    onStart() {
      if (test) test.plays++
      target.dataset.speaking = 'playing'
      target.innerHTML = icon('square') + '듣기 중지' + (test ? ' (' + test.plays + '/2)' : '')
    },
    onEnd() {
      delete target.dataset.speaking
      target.removeAttribute('aria-label')
      target.innerHTML = test ? icon('volume-2') + '질문 듣기 (' + test.plays + '/2)' : original
      if (test) target.disabled = test.plays >= 2
    },
    onError() {
      const msg =
        voice === 'system'
          ? '기기 영어 음성을 사용할 수 없습니다. 설정에서 Heart를 선택하세요.'
          : '음성을 재생하지 못했습니다. 네트워크와 음성 파일을 확인하거나 다른 음성을 선택하세요.'
      if ($('#voiceStatus')) $('#voiceStatus').textContent = msg
      else notice(msg)
    },
  })
}
function register(tag: string, template: () => string) {
  customElements.define(
    tag,
    class extends HTMLElement {
      connectedCallback() {
        this.innerHTML = template()
      }
    },
  )
}
register('studio-header', () => header(page, searchLabel()))
function syncKeyLock() {
  const button = $('button[data-action="keylock"]')
  button.hidden = !connections.configured()
  if (button.hidden) return
  const unlocked = connections.unlocked
  const label = t(unlocked ? 'AI 연결 잠그기' : 'AI 연결 잠금 해제')
  button.innerHTML = icon(unlocked ? 'lock-keyhole-open' : 'lock-keyhole')
  button.setAttribute('aria-label', label)
  button.title = label
  if (unlocked) button.removeAttribute('aria-haspopup')
  else button.setAttribute('aria-haspopup', 'dialog')
}
const prepareAI: typeof promptForAI = async (stage, role) => {
  const ready = await promptForAI(stage, role)
  syncKeyLock()
  return ready
}
function filters() {
  return `<div class="filters">
  <select aria-label="${t('주제')}" id="topic">${options(['전체 주제', ...topics], topic)}</select>
  <select aria-label="${t('유형')}" id="type">${options(['전체 유형', ...types], type)}</select>
  ${btn('only', 'bookmark', '북마크', onlySaved ? 'on' : '', `aria-pressed="${onlySaved}"`)}
  ${btn('unanswered', '', '미응답', answered ? 'on' : '', `aria-pressed="${!!answered}"`)}
  ${btn('reset', 'refresh-cw', '초기화')}</div>`
}
function rows() {
  const list = matches()
  const pages = Math.ceil(list.length / pageSize)
  listPage = Math.max(0, Math.min(listPage, pages - 1))
  const start = listPage * pageSize
  const navigation =
    pages < 2
      ? ''
      : `<div class="pagination">
  <small>${start + 1}–${Math.min(start + pageSize, list.length)} / ${list.length}문제</small>
  ${btn('backpage', 'chevron-left', '', '', 'aria-label="이전 페이지" ' + (!listPage ? 'disabled' : ''))}
  <input aria-label="${t('페이지 번호')}" type="number" min="1" max="${pages}" id="pageNumber" value="${listPage + 1}"> / ${pages}
  ${btn('forwardpage', 'chevron-right', '', '', 'aria-label="다음 페이지" ' + (listPage >= pages - 1 ? 'disabled' : ''))}</div>`
  return (
    navigation +
    (list
      .slice(start, start + pageSize)
      .map(
        (b) =>
          `<div class="row">${btn('q-' + b.id, '', `<b>Q${pad(b.id + 1)}</b><small>${esc(t(b.topic))} · ${esc(t(b.type))}</small><span>${b.en}</span>`)}${mark(b)}</div>`,
      )
      .join('') || `<p class="empty">${t('조건에 맞는 문제가 없습니다. 필터를 초기화해 보세요.')}</p>`)
  )
}
function mark(b: Question) {
  return btn(
    'mark-' + b.id,
    'bookmark',
    '',
    saved.includes(b.id) ? 'marked' : '',
    `aria-label="${t('북마크')}" title="${t('북마크')}" aria-pressed="${saved.includes(b.id)}"`,
  )
}
register(
  'question-list',
  () => `<section><h2>${t('문제은행')} <small>${matches().length}문제</small></h2>
<div class="tools"><input type="search" id="search" placeholder="${t('번호, 주제, 한글·영어 검색')}" aria-label="${t('문제 검색')}" value="${esc(search)}">${filters()}</div>
<div id="rows">${rows()}</div></section>`,
)
register('question-card', () => questionCard(q, translation, speed))
function answerOptions() {
  const answers = records.filter((r) => r.id === q.id).sort((a, b) => b.date - a.date)
  return answers.map((answer, index) => {
    const date = new Date(answer.date).toLocaleString(currentLocale())
    return `<option value="${answer.date}" ${answer === record ? 'selected' : ''}>${t('답변')} ${answers.length - index} · ${esc(date)} · ${t(answer.blob ? '녹음' : '텍스트')}</option>`
  }).join('') + `<option value="" ${record ? '' : 'selected'}>${t('새 답변')}</option>`
}
function recordingURL(blob: Blob) {
  return objectURL ??= URL.createObjectURL(blob)
}
function answerPlayer() {
  return record?.blob
    ? `<answer-player src="${recordingURL(record.blob)}" data-seconds="${record.seconds ?? 0}"></answer-player>`
    : ''
}
register('voice-recorder', () => {
  const audio = record?.blob
  const practice = page === 'practice'
  const savedAnswers = practice && records.some((r) => r.id === q.id)
  return `<div class="recHead">
    <b>${icon('mic')} ${t('내 답변')}</b>
    ${practice ? `<select id="answer-choice" aria-label="${t('내 답변 선택')}" ${savedAnswers ? '' : 'hidden'}>${answerOptions()}</select>` : ''}
    <span id="duration" hidden></span>
    ${
    audio
      ? `<div class="answer-tools">
  <a href="${recordingURL(audio)}" download="${audio instanceof File && audio.name ? esc(audio.name) : 'opic-' + record!.date + '.' + (audio.type.includes('mp4') ? 'mp4' : audio.type.includes('ogg') ? 'ogg' : 'webm')}" aria-label="${t('녹음 다운로드')}" title="${t('녹음 다운로드')}">${icon('download')}</a>${btn('redo', 'refresh-cw', '다시 녹음')}</div>`
      : ''
    }
  </div>
  <div class="recording" ${audio ? 'hidden' : ''}>${wave()}${btn('record', 'mic', '녹음 시작', 'primary')}${wave()}</div>
  ${practice ? '' : answerPlayer()}`
})
function transcriptReview(r: ResponseRecord) {
  const t = r?.metrics?.timeline
  const retry =
    r?.blob && r.original && !t?.timed
      ? `<p>단어 시간이 없습니다. 기기에서 Whisper Tiny로 전사 원본과 일치하는 단어를 찾을 수 있습니다. 첫 사용 시 모델을 다운로드합니다.</p>
      <div class="tools">${btn('retime', 'refresh-cw', '기기에서 단어 시간 찾기', 'outline')}${taskProgress('retime')}</div>`
      : ''
  return (r?.blob && t ? '<speech-review></speech-review>' : '') + retry
}
window.addEventListener('audio-output-error', () =>
  notice('선택한 출력 장치를 사용할 수 없습니다. 설정 → 오디오 장치에서 확인하세요.'),
)
document.addEventListener('answer-playback-error', () =>
  notice('녹음을 재생할 수 없습니다. 파일을 확인하세요.'),
)
function mountReview() {
  const review = $('speech-review'),
    audio = $('audio'),
    t = record?.metrics?.timeline
  if (audio) void routeAudio(audio)
  if (!(review instanceof SpeechReview) || !audio || !t) return
  review.attach(t, audio, notice)
  const feedback = $('.grading-detail .feedback')
  if (!feedback || record?.text !== record?.original || !t.timed) return
  const content = feedback.textContent ?? ''
  let cursor = 0
  const fragment = document.createDocumentFragment()
  for (const match of content.matchAll(/^(\d+번 )“([^”\n]+)”/gm)) {
    const start = quoteStart(t, match[2])
    if (start == null) continue
    const button = document.createElement('button')
    button.className = 'jump'
    button.textContent = '“' + match[2] + '”'
    button.title = start + '초부터 듣기'
    button.onclick = () => review.playFrom(start)
    fragment.append(content.slice(cursor, match.index), match[1], button)
    cursor = match.index + match[0].length
  }
  fragment.append(content.slice(cursor))
  feedback.replaceChildren(fragment)
}
function answerSource(answer = record) {
  return t(!answer?.original
    ? '직접 입력 또는 이전 기록'
    : answer.original === answer.text
      ? 'STT 원본'
      : '수정본')
}
function feedback(r?: Feedback | null) {
  return r?.feedback ? esc([r.assessedBy, r.feedback].filter(Boolean).join('\n\n')) : ''
}
function audioOption(label: string, enabled = true) {
  return supportsAudioInput(config.ai)
    ? `<label class="audio-option"><input id="includeAudio" type="checkbox" ${enabled ? '' : 'disabled'}>${label}</label>`
    : ''
}
function taskProgress(task: StudyTask) {
  const job = studyJobs.get(studyScope(task))
  return `<span class="task-progress" data-task="${task}" ${job?.task === task ? '' : 'hidden'}>${job?.task === task ? jobProgress(job) : '<span role="status"></span>'}</span>`
}
function studyScope(task: StudyTask, answer = record, session = exam?.session) {
  return task.startsWith('batch') ? 'session-' + session?.date : 'answer-' + answer?.date
}
function jobProgress(job: StudyJob, announce = false) {
  return `<span data-study-job="${job.id}" class="task-progress">
    <span data-job-status ${announce ? 'role="status"' : ''}>${esc(job.status)}</span>
    <progress max="100" aria-label="로컬 전사 진행률" ${job.local && job.started && !job.controller.signal.aborted ? '' : 'hidden'} ${job.percent === undefined ? '' : `value="${job.percent}"`}></progress>
    ${btn('canceljob-' + job.id, 'x', '취소', 'outline', job.controller.signal.aborted ? 'disabled' : '')}
  </span>`
}
function updateJobProgress(job: StudyJob) {
  document.querySelectorAll(`[data-study-job="${job.id}"]`).forEach((element) => {
    element.querySelector('[data-job-status]')!.textContent = job.status
    const bar = element.querySelector('progress')!
    bar.hidden = !job.local || !job.started || job.controller.signal.aborted
    if (job.percent === undefined) bar.removeAttribute('value')
    else bar.value = job.percent
    element.querySelector('button')!.disabled = job.controller.signal.aborted
  })
}
function showStudyJobs() {
  const list = $('#study-jobs')
  list.hidden = !studyJobs.size
  list.innerHTML = [...studyJobs.values()].map((job) =>
    `<div class="study-job"><strong>${esc(job.title)}</strong>${jobProgress(job, true)}</div>`,
  ).join('')
}
function showInlineJob(job: StudyJob, outcome?: string) {
  if (job.scope !== studyScope(job.task)) return
  const inline = $(`.task-progress[data-task="${job.task}"]`)
  if (!inline) return
  inline.hidden = false
  if (outcome === undefined) inline.innerHTML = jobProgress(job)
  else {
    inline.innerHTML = '<span role="status"></span>'
    inline.firstElementChild!.textContent = outcome
  }
}
function gradingModels() {
  return connections.state.profiles.flatMap((profile) =>
    routesFor(profile, 'ai').flatMap(([route, config], _, routes) =>
      config.models.map((model) => ({
        selection: { id: profile.id, route, model: model.id },
        label: profile.name + ' · ' + (model.name || model.id || profile.provider) +
          (routes.length > 1
            ? ' · ' + [(formats as Record<string, string>)[config.format] ?? config.format, config.path].filter(Boolean).join(' ')
            : ''),
      })),
    ),
  )
}
function gradingModelSelect() {
  const models = gradingModels()
  const active = connections.state.ai
  const selected = models.findIndex(({ selection }) =>
    active?.id === selection.id && (active.route ?? 'ai') === selection.route && active.model === selection.model,
  )
  const title = models[selected]?.label ?? t(models.length ? '모델 선택' : '등록된 모델 없음')
  return `<button type="button" class="outline" id="gradingTrigger" popovertarget="gradingPicker"
    aria-label="${t('채점 모델 선택')} · ${esc(title)}" ${models.length ? '' : 'disabled'}>
    <span>${esc(title)}</span>${icon('chevron-down', 16)}
  </button>
  <div id="gradingPicker" popover>
    <input type="search" placeholder="${t('연결 이름, 모델 이름 또는 ID 검색')}" aria-label="${t('채점 모델 검색')}"
      aria-controls="gradingModel" autocomplete="off" autofocus>
    <select id="gradingModel" size="7" aria-label="${t('채점 모델 선택')}">
      <option value="" ${selected === -1 ? 'selected' : ''}>${t('모델 선택')}</option>
      ${models.map(({ label, selection }, i) =>
        `<option value="${i}" data-model="${esc(selection.model)}" ${i === selected ? 'selected' : ''}>${esc(label)}</option>`,
      ).join('')}
    </select>
    <p role="status" hidden>${t('검색 결과가 없습니다.')}</p>
  </div>`
}
function filterGradingModels(picker: HTMLElement) {
  const search = picker.querySelector('input')!
  const list = picker.querySelector('select')!
  const query = search.value.trim().toLowerCase()
  let first = -1
  let current = -1
  for (const option of list.options) {
    const text = option.text + ' ' + (option.dataset.model ?? '')
    option.hidden = !!query && (!option.value || !text.toLowerCase().includes(query))
    if (option.hidden) continue
    if (first === -1) first = option.index
    if (option.defaultSelected) current = option.index
  }
  list.hidden = first === -1
  picker.querySelector('p')!.hidden = !list.hidden
  list.selectedIndex = current === -1 ? first : current
  list.selectedOptions[0]?.scrollIntoView({ block: 'nearest' })
}
document.addEventListener('toggle', (event) => {
  const picker = event.target
  if (!(picker instanceof HTMLElement) || picker.id !== 'gradingPicker' || !picker.matches(':popover-open')) return
  const trigger = $('#gradingTrigger').getBoundingClientRect()
  const above = trigger.top > innerHeight - trigger.bottom
  picker.style.left = Math.max(8, Math.min(trigger.left, innerWidth - picker.offsetWidth - 8)) + 'px'
  picker.style.top = above ? 'auto' : trigger.bottom + 5 + 'px'
  picker.style.bottom = above ? innerHeight - trigger.top + 5 + 'px' : 'auto'
  picker.style.maxHeight = Math.max(trigger.top, innerHeight - trigger.bottom) - 13 + 'px'
  const search = picker.querySelector('input')!
  search.value = ''
  filterGradingModels(picker)
  search.focus({ preventScroll: true })
}, true)
function gradingControls(task: 'grade' | 'batchgrade', modelOptions: string, disabled = false) {
  return `<div class="grading-controls">
    <div class="grading-actions">
      ${btn(task, 'sparkles', 'AI 채점', 'primary', disabled ? 'disabled' : '')}
      ${gradingModelSelect()}
      ${btn('criteria', 'book-open', '평가 기준 보기', '', 'aria-haspopup="dialog"')}
    </div>
    ${modelOptions}
    ${taskProgress(task)}
  </div>`
}
function details() {
  if (panel === 'example') {
    const { cue, alternative } = practiceFor(q)
    return `<h3>${t('예시 답변')} ${btn('sample', 'volume-2', '예시 듣기', 'sound')}</h3><p lang="en">${q.sample}</p>
    <details><summary>${t('다르게 말해 보기 · 오픽노잼 강의 참고')}</summary>
    <p>${esc(cue)}</p>
    ${alternative ? `<p lang="en">${esc(alternative)}</p>` : ''}
    <p>${t('강사의 제안을 응용한 연습입니다. 이 방식은 채점 조건이 아닙니다.')}</p></details>`
  }
  if (panel === 'tip')
    return `<h3>${t('답변 해설')}</h3><p>${q.tip}</p><h3>${t('핵심 표현')}</h3><p>${q.phrase.replace('|', '　·　')}</p>`
  if (panel === 'review')
    return `
  ${sessions
    .filter((s) => record && s.dates.includes(record.date))
    .map((s) => btn('session-' + s.date, 'chevron-left', '실전 결과로 돌아가기', 'outline'))
    .join('')}
  <h3>${t('답변 전사')} ${btn('settings', 'settings', '설정')}</h3>
  <transcription-picker></transcription-picker>
  <div class="tools">${btn('transcribe', 'file-text', '녹음 전사', 'outline', record?.blob ? '' : 'disabled')}
  ${taskProgress('transcribe')}
  ${btn('import', 'headphones', '녹음 파일 열기')}<input type="file" accept="audio/*" id="file" hidden></div>
  ${transcriptReview(record)}
  ${record?.original ? `<details class="original"><summary>전사 원본 확인 · ${esc(record.sttModel)}</summary><p lang="en">${esc(record.original)}</p>${btn('restore', 'refresh-cw', '원본으로 되돌리기', 'outline')}</details>` : ''}
  <strong id="answerSource">${answerSource()}</strong>
  <textarea id="answer" rows="5" aria-label="${t('영어 답변')}" placeholder="${t('녹음 후 전사하거나 영어 답변을 직접 입력하세요.')}">${esc(record?.text)}</textarea>`
  return ''
}
function answerGrading() {
  if (panel !== 'review') return ''
  return `
  <p>${config.ai.format === 'none'
    ? t('AI 채점에서 사용할 연결을 선택하세요.')
    : t('질문과 답변, 원본이면 발화 지표도 {provider}에 보냅니다. 단일 답변은 연습용 참고 수준만 표시합니다.', { provider: esc(config.ai.name) })}</p>
  ${q.topic === '자기소개' ? `<p>${t('자기소개는 준비 문항으로 등급 판정에서 제외합니다.')}</p>` : ''}
  ${gradingControls(
    'grade',
    record?.blob && record.original
      ? audioOption(t('음성 첨부 · {provider}에 녹음을 전송해 발음과 쉼 분석 (원본만)', { provider: esc(config.ai.name) }), record.text === record.original)
      : '',
  )}
  <div class="feedback">${feedback(record)}</div>`
}
function searchLabel() {
  return (
    [
      search,
      topic === '전체 주제' ? '' : t(topic),
      type === '전체 유형' ? '' : t(type),
      onlySaved ? t('북마크') : '',
      answered ? t('미응답') : '',
    ]
      .filter(Boolean)
      .join(' · ') || t('번호, 주제, 질문 검색')
  )
}
function syncPracticeList() {
  const list = matches(),
    pos = list.indexOf(q)
  $('.quick-search span').textContent = searchLabel()
  $('.toolbar [data-action="random"]').disabled = list.length < 2
  syncBookmark($('.toolbar [data-action^="mark-"]'), q.id)
  $('.pager [data-action="prev"]').disabled = pos <= 0
  $('.pager [data-action="next"]').disabled = pos >= list.length - 1
  $('.pager div').innerHTML = `<b>${pad(pos + 1)}</b> / ${pad(list.length)}`
  updateMenu()
}
register('practice-view', () => {
  const list = matches(),
    pos = list.indexOf(q)
  return `<div class="toolbar"><div>${btn('random', 'shuffle', '랜덤 문제', '', list.length < 2 ? 'disabled' : '')}<em></em>${mark(q)}</div></div>
  <article><question-card class="${q.topic === '집' ? 'home' : 'other'}"></question-card>
  <div class="answer-area" ${panel === 'review' ? 'data-review' : ''}>
  <voice-recorder></voice-recorder>
  ${record?.blob ? `<div class="answer-player-dock">${answerPlayer()}</div>` : ''}
  <div class="actions">${[
    ['example', 'book-open', '예시 답변'],
    ['tip', 'lightbulb', '해설'],
    ['review', 'sparkles', '전사 · AI 채점'],
  ]
    .map(([id, i, t]) => btn(id, i, t, panel === id ? 'on' : '', `aria-expanded="${panel === id}"`))
    .join('')}</div>
  <div class="detail" ${panel ? '' : 'hidden'}>${details()}</div></div>
  <div class="detail grading-detail" ${panel === 'review' ? '' : 'hidden'}>${answerGrading()}</div></article>
  <div class="pager">${btn('prev', 'chevron-left', '이전 문제', 'outline', pos <= 0 ? 'disabled' : '')}
  <div><b>${pad(pos + 1)}</b> / ${pad(list.length)}</div>${btn('next', '', t('다음 문제') + icon('chevron-right'), 'outline', pos === list.length - 1 ? 'disabled' : '')}</div>`
})
function historyDelete(action: 'delete' | 'forget', date: number, label: string) {
  const name = esc(label)
  return `<div class="history-delete">
    ${btn('canceldelete', 'x', '', 'history-delete-cancel', 'type="button" aria-label="삭제 취소" title="삭제 취소" hidden')}
    ${btn(action + '-' + date, 'trash-2', '', 'history-delete-action', `type="button" data-label="${name}" aria-label="${name}" title="${name}"`)}
  </div>`
}
register(
  'study-history',
  () => `<section><h2>${t('학습 기록')} <small>${records.length}개</small></h2>
  ${sessions.length ? `<h3>${t('실전 모드')}</h3>${sessions.map((s) => `<div class="row">${btn('session-' + s.date, 'headphones', `<small>${new Date(s.date).toLocaleString('ko-KR')}</small><span>${s.ids.length}문제 · ${feedbackStatus(s, '종합 평가 완료') || '결과 보기'}</span>`)}${historyDelete('forget', s.date, '시험 결과 삭제')}</div>`).join('')}<h3>${t('개별 답변')}</h3>` : ''}
${
  records
    .map(
      (
        r,
      ) => `<div class="row">${btn('open-' + r.date, r.blob ? 'mic' : 'file-text', `<small>${new Date(r.date).toLocaleString('ko-KR')}</small><span>Q${pad(r.id + 1)} · ${bank[r.id].topic} · ${bank[r.id].type}　${feedbackStatus(r, '채점 완료') || (r.text ? '답변 작성' : time(r.seconds ?? 0))}</span>`)}
${historyDelete('delete', r.date, '기록 삭제')}</div>`,
    )
    .join('') || `<p class="empty">${t('녹음하거나 답변을 작성하면 이 브라우저에 기록이 저장됩니다.')}</p>`
}</section>`,
)
register('mock-exam', () => {
  if (!exam)
    return `<section class="mock"><h2>${t('실전 모드')}</h2>
  <p>${t('문제은행에서 무작위로 출제합니다. 시험 중에는 질문이 보이지 않으며 두 번까지 들을 수 있습니다.')}</p>
  <p>${t('답변을 녹음하고 다음 문제로 넘어가세요. 제한 시간이 끝나면 녹음을 저장합니다.')}</p>
  <label>${t('모의시험 구성')} <select id="length"><option value="15">${t('15문제 · 40분')}</option><option value="5">${t('5문제 · 12분')}</option><option value="3">${t('3문제 · 6분')}</option></select></label>
  ${btn('start', 'headphones', '시험 시작', 'primary')}</section>`
  if (exam.done) return examResults(exam)
  return `<section class="mock"><h2 class="exam-heading"><span>${t('실전 모드')}</span><span>${exam.index + 1} / ${exam.items.length}</span><span id="clock" role="timer" aria-label="${t('남은 시간')}"></span></h2>
  ${icon('headphones', 64)}<p>${t('질문을 듣고 영어로 답변하세요.')}</p>
  ${btn('listen', 'volume-2', t('질문 듣기') + ' (' + exam.plays + '/2)', 'sound', exam.plays >= 2 ? 'disabled' : '')}
  ${btn('reveal', 'file-text', '음성 오류 시 원문 확인')}
  <voice-recorder></voice-recorder>
  <div class="pager">${btn('end', '', '시험 종료')}${btn('advance', 'arrow-right', exam.index === exam.items.length - 1 ? '제출하기' : '다음 문제', 'primary')}</div></section>`
})
function examEntries(exam: Exam) {
  return exam.items.flatMap((item, i) =>
    item.topic === '자기소개' ? [] : [entry(item, exam.answers[i], i + 1, true)],
  )
}
function examRecordings(exam: Exam) {
  return exam.items.flatMap((item, i) => {
    const answer = exam.answers[i]
    return item.topic !== '자기소개' && answer?.original?.trim() && answer.blob
      ? [{ number: i + 1, blob: answer.blob }]
      : []
  })
}
function examResults(exam: Exam) {
  const rows = examEntries(exam)
  const status = coverage(rows)
  const remaining = exam.answers.filter(
    (r, i) => r?.blob && !r.original && exam.items[i].topic !== '자기소개',
  ).length
  const recordings = examRecordings(exam).length
  return `<section class="results"><h2>${t('실전 모드 결과')}</h2>
  <h3>${t('전체 답변 종합 평가')} ${btn('settings', 'settings', '설정')}</h3>
  <p>${t('녹음')} ${exam.answers.filter((r) => r?.blob).length}/${exam.items.length} · ${t('평가용 원본')} ${status.answered}/${rows.length} · ${t('{count}개 과제 유형', { count: status.types })}</p>
  <p>${t('자기소개는 제외합니다.')} ${t(config.stt.format === 'local'
    ? '일괄 전사는 {provider}에서 기기 안에서 처리합니다.'
    : '일괄 전사는 {provider}에 미전사 녹음을 전송합니다.', { provider: esc(config.stt.name) })}
  ${config.ai.format === 'none' ? t('종합 채점에 사용할 AI 연결을 선택하세요.')
    : t('종합 채점은 {provider}에 질문과 전사 원본, 발화 지표를 보냅니다.', { provider: esc(config.ai.name) })}</p>
  ${status.limited ? `<p>${t('평가용 답변이 3개 미만이거나 유형이 2개 미만이면 등급을 보류하고 피드백만 제공합니다.')}</p>` : ''}
  <div class="tools">${btn('batchstt', 'file-text', t('일괄 전사') + ' (' + remaining + ')', 'outline', remaining ? '' : 'disabled')}
  ${taskProgress('batchstt')}</div>
  ${gradingControls(
    'batchgrade',
    recordings ? audioOption(t('음성 첨부 · {provider}에 문항 녹음 {count}개를 전송해 발음과 쉼 분석', {
      provider: esc(config.ai.name), count: recordings,
    })) : '',
    !status.answered || remaining > 0,
  )}
  <div class="feedback">${feedback(exam.session)}</div>
  <h3>${t('문항별 검토')}</h3>
  ${exam.items
    .map((b, i) => {
      const r = exam.answers[i]
      const state = b.topic === '자기소개' ? '준비 문항' : r?.original ? '전사 완료' : r ? '미전사' : '미응답'
      return `<div class="row">${btn(r ? 'open-' + r.date : 'q-' + b.id, r ? 'circle-check' : 'mic-off', `<small>${t('{number}번', { number: i + 1 })} · ${t(state)}</small><span>${b.en}</span>`)}</div>`
    })
    .join('')}${btn('again', 'refresh-cw', '새 시험')}</section>`
}
function storeSession(session: Session) {
  return db('put', structuredClone(session), 'sessions').catch(() =>
    notice('시험 결과를 저장하지 못했습니다. 저장 공간을 확인하세요.'),
  )
}
function invalidate(date: number) {
  for (const session of sessions)
    if (session.dates.includes(date) && session.feedback) {
      clearFeedback(session)
      storeSession(session)
    }
}
function showHistoryConfirmation(group: Element, confirming: boolean) {
  const button = group.querySelector<HTMLButtonElement>('.history-delete-action')!
  const cancel = group.querySelector<HTMLButtonElement>('.history-delete-cancel')!
  const label = button.dataset.label! + (confirming ? ' 확인' : '')
  group.toggleAttribute('data-confirming', confirming)
  cancel.hidden = !confirming
  button.innerHTML = icon(confirming ? 'check' : 'trash-2')
  button.title = label
  button.setAttribute('aria-label', label)
  return button
}
let deletingHistory = false
async function deleteHistory(button: HTMLButtonElement, date: number, session: boolean) {
  const group = button.closest('.history-delete')!
  if (deletingHistory) return
  if (!group.hasAttribute('data-confirming')) {
    const previous = $('study-history .history-delete[data-confirming]')
    if (previous) showHistoryConfirmation(previous, false)
    showHistoryConfirmation(group, true).focus()
    return
  }
  const row = group.closest('.row')!
  const view = row.closest('study-history')!
  const index = [...view.querySelectorAll('.row')].indexOf(row)
  const open = row.querySelector<HTMLButtonElement>(':scope > button')!
  const cancel = group.querySelector<HTMLButtonElement>('.history-delete-cancel')!
  deletingHistory = true
  button.disabled = cancel.disabled = open.disabled = true
  try {
    if (session) {
      await db('delete', date, 'sessions')
      sessions = sessions.filter((s) => s.date !== date)
    } else {
      await db('delete', date)
      invalidate(date)
      records = records.filter((r) => r.date !== date)
      if (record?.date === date) record = records.find((r) => r.id === q.id)
      if (answered) refreshAnswered()
    }
  } catch {
    showHistoryConfirmation(group, false)
    button.disabled = cancel.disabled = open.disabled = false
    if (button.isConnected) button.focus()
    notice('학습 기록을 삭제하지 못했습니다. 다시 시도하세요.')
    return
  } finally {
    deletingHistory = false
  }
  const restoreFocus = view.isConnected && !$('.workspace').hidden &&
    (document.activeElement === document.body || row.contains(document.activeElement))
  render()
  if (restoreFocus) {
    const next = document.querySelectorAll<HTMLButtonElement>('study-history .row > button:first-child')
    ;(next[Math.min(index, next.length - 1)] ?? $('studio-header [data-action="history"]')).focus()
  }
}
async function finish() {
  if (!exam || exam.done) return
  const current = exam
  exam.answers[exam.index] = record
  exam.done = true
  exam.session = {
    date: Date.now(),
    ids: exam.items.map((b) => b.id),
    dates: exam.items.map((_, i) => current.answers[i]?.date ?? null),
  }
  sessions.unshift(exam.session)
  await storeSession(exam.session)
  if (exam === current && page === 'exam') render()
}
function tick() {
  if (!exam || exam.done || page !== 'exam') return
  const seconds = Math.ceil((exam.end - Date.now()) / 1000)
  if (seconds <= 0) {
    if (recorder) stopRecording()
    else finish()
  } else $('#clock').textContent = time(seconds)
}
setInterval(tick, 500)
// Show real microphone levels when the browser exposes the Web Audio API.
function monitor(stream: MediaStream, rec: MediaRecorder) {
  if (!window.AudioContext) return
  let context: AudioContext | undefined
  try {
    context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024
    context.createMediaStreamSource(stream).connect(analyser)
    const data = new Float32Array(analyser.fftSize)
    const bars = [...document.querySelectorAll('.wave')].map((w) => [...w.querySelectorAll('i')])
    const levels = new Array(bars[0].length).fill(0)
    const update = setInterval(() => {
      analyser.getFloatTimeDomainData(data)
      const rms = Math.sqrt(data.reduce((sum, n) => sum + n * n, 0) / data.length)
      levels.push(Math.min(1, Math.sqrt(rms) * 2.25))
      levels.shift()
      for (const row of bars) row.forEach((bar, j) => (bar.style.height = 4 + levels[j] * 42 + 'px'))
    }, 55)
    rec.addEventListener(
      'stop',
      () => {
        clearInterval(update)
        context?.close()
      },
      { once: true },
    )
  } catch {
    context?.close()
  }
}
let interval: number
async function startRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
    return notice('녹음에는 HTTPS 또는 localhost와 지원 브라우저가 필요합니다.')
  pending = true
  stopSpeech()
  $('audio')?.pause()
  let stream: MediaStream | undefined
  try {
    stream = await navigator.mediaDevices.getUserMedia(recordingOptions(localStorage))
    if (exam?.done) {
      stream?.getTracks().forEach((t) => t.stop())
      return
    }
    const rec = new MediaRecorder(stream),
      parts: Blob[] = []
    rec.ondataavailable = (e) => {
      if (e.data.size) parts.push(e.data)
    }
    const start = Date.now()
    rec.onstop = () => {
      clearInterval(interval)
      stream?.getTracks().forEach((t) => t.stop())
      recorder = null
      if (parts.length) {
        addAnswer({
          seconds: Math.round((Date.now() - start) / 1000),
          blob: new Blob(parts, { type: rec.mimeType || parts[0].type }),
        })
        save()
      } else notice('녹음 데이터가 없습니다. 다시 시도하세요.')
      render()
    }
    rec.start(1000)
    recorder = rec
    const player = $('.answer-player-dock') ?? $('answer-player')
    player?.remove()
    $('.answer-tools')?.remove()
    $('speech-review')?.remove()
    const choice = document.querySelector<HTMLSelectElement>('#answer-choice')
    if (choice) choice.disabled = true
    const row = $('.recording')
    row.hidden = false
    row.classList.add('live')
    monitor(stream, rec)
    row.querySelector('button')!.innerHTML = icon('square') + '녹음 정지'
    const duration = $('#duration')
    duration.hidden = false
    duration.textContent = '00:00'
    interval = setInterval(() => (duration.textContent = time((Date.now() - start) / 1000)), 250)
  } catch (e) {
    stream?.getTracks().forEach((t) => t.stop())
    if (e instanceof DOMException && ['OverconstrainedError', 'NotFoundError'].includes(e.name))
      return notice('마이크를 찾을 수 없습니다. 설정 → 오디오 장치에서 마이크를 선택하세요.')
    notice('마이크를 사용할 수 없습니다. 연결과 녹음 권한을 확인하세요.')
  } finally {
    pending = false
  }
}
function stopRecording() {
  if (recorder?.state === 'recording') recorder.stop()
}
function settings(tab: Tab = 'general', profileId?: string) {
  stopSpeech()
  $('audio')?.pause()
  const openSettings = $('studio-settings')
  if (openSettings) return openSettings.show(tab, profileId)
  const screen = document.createElement('studio-settings')
  const workspace = $('.workspace')
  const position = workspace.scrollTop
  workspace.hidden = true
  screen.studyData = async (remove) => {
    if (exam && !exam.done) throw Error('실전 모드를 종료한 뒤 녹음과 학습 기록을 관리하세요.')
    const data = await changeStudyData(await openDatabase(), remove)
    if (remove) {
      records = data.answers
      sessions = data.sessions
      record = records.find((r) => r.date === record?.date) ?? records.find((r) => r.id === q.id)
      if (exam?.done) {
        const session = sessions.find((s) => s.date === exam?.session?.date)
        if (!session) exam = null
        else {
          exam.session = session
          exam.answers = session.dates.map((date) => records.find((r) => r.date === date))
        }
      }
      if (answered) refreshAnswered()
      render()
    }
    return data
  }
  workspace.after(screen)
  screen.addEventListener('preview', (e) => speak(bank[0].en, (e as CustomEvent<HTMLButtonElement>).detail))
  screen.addEventListener('leave', () => {
    stopSpeech()
    screen.remove()
    if (location.hash === '#privacy') history.replaceState(null, '', location.pathname + location.search)
    workspace.hidden = false
    syncKeyLock()
    if (page === 'practice' && panel === 'review') {
      replaceDetails($('.detail'))
    } else if (page === 'history' || (page === 'exam' && exam?.done)) render()
    else {
      const player = $('audio')
      if (player) void routeAudio(player)
    }
    workspace.scrollTop = position
  })
  screen.show(tab, profileId)
}
function modal(content: string) {
  const d = $('dialog')
  d.innerHTML = content
  const title = d.querySelector('h2, h3')!
  const header = document.createElement('div')
  header.className = 'dialog-heading'
  title.replaceWith(header)
  title.id = 'dialog-title'
  d.setAttribute('aria-labelledby', title.id)
  header.append(title)
  header.insertAdjacentHTML('beforeend', btn('close', 'x', '', 'close', `aria-label="${t('닫기')}"`))
  showOverlay(d)
}
function studyTransfer(importing: boolean) {
  stopSpeech()
  $('audio')?.pause()
  modal(`<section class="study-transfer"><h2>${t('학습 기록')} ${importing ? '불러오기' : '내보내기'}</h2>
    ${importing ? '<p>같은 시각의 기록은 기존 내용을 유지하고 빠진 녹음이나 답변만 추가합니다.</p><input type="file" accept=".opic" aria-label="학습 기록 백업 파일">' : '<p>백업 파일에 담을 항목을 선택하세요.</p>'}
    <div class="transfer-options"></div>
    <p role="status"></p>
    <div class="form-buttons">${btn('close', '', '취소', 'outline')}<button type="button" class="primary" disabled>${importing ? '불러오기' : '파일 저장'}</button></div></section>`)
  const dialog = $('dialog'),
    view = $('.study-transfer')
  const status = view.querySelector<HTMLElement>('[role=status]')!
  const options = view.querySelector<HTMLElement>('.transfer-options')!
  const action = view.querySelector<HTMLButtonElement>('.primary')!
  const input = view.querySelector<HTMLInputElement>('input[type=file]')
  const checked = (name: string) =>
    !!options.querySelector<HTMLInputElement>('[name="' + name + '"]')?.checked
  const option = (name: string, title: string, detail: string, selected: boolean, disabled = false) =>
    `<label><input type="checkbox" name="${name}" ${selected && !disabled ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span>${title}<small>${esc(detail)}</small></span></label>`
  let data: Backup | undefined
  async function preview() {
    const file = input?.files?.[0]
    action.disabled = true
    data = undefined
    options.replaceChildren()
    status.textContent = '기록 확인 중…'
    try {
      if (input && !file) {
        status.textContent = ''
        return
      }
      const result: Backup = file
        ? await unpackStudy(file, bank.length)
        : await changeStudyData(await openDatabase())
      if (!view.isConnected || file !== input?.files?.[0]) return
      data = result
      const files = result.answers.filter((a) => a.blob)
      const entries = result.answers.filter((a) => !a.blob || hasHistory(a)).length
      const hasStudy = !!(result.answers.length || result.sessions.length)
      const profiles = (importing ? result.settings?.connections : connections.state)?.profiles ?? []
      const encrypted = profiles.filter((p) => supportedKey(p.protectedKey)).length
      const plain = profiles.filter((p) => p.plainKey).length
      const description = [
        `AI 연결 ${profiles.length}개`,
        encrypted && `암호화된 API 키 ${encrypted}개`,
        plain && `평문 API 키 ${plain}개`,
        '전사, 채점, 읽기 설정',
      ]
        .filter(Boolean)
        .join(' · ')
      if (!importing) {
        options.innerHTML =
          option(
            'audio',
            '녹음 파일',
            `${files.length}개 · ${size(files.reduce((n, r) => n + r.blob!.size, 0))}`,
            true,
            !files.length,
          ) +
          option(
            'history',
            '학습 기록',
            `답변 ${entries}개 · 실전 ${result.sessions.length}회 · 전사, 발화 분석 및 AI 채점`,
            true,
            !entries && !result.sessions.length,
          ) +
          option('bookmarks', '북마크', `저장한 문제 ${saved.length}개`, false, !saved.length) +
          option('settings', '앱 설정', description, false)
      } else {
        if (!hasStudy && !result.bookmarks?.length && !result.settings) {
          status.textContent = '백업에 불러올 항목이 없습니다.'
          return
        }
        const dates = new Set(records.map((r) => r.date)),
          exams = new Set(sessions.map((s) => s.date))
        const duplicates =
          result.answers.some((a) => dates.has(a.date)) || result.sessions.some((s) => exams.has(s.date))
        options.innerHTML =
          (duplicates
            ? option(
                'overwrite',
                '같은 시각의 기록 덮어쓰기',
                '현재 기록을 백업 당시 내용으로 바꿉니다.',
                false,
              )
            : '') +
          (result.settings
            ? option('settings', '앱 설정 복원', description, !hasStudy && !result.bookmarks?.length)
            : '')
      }
      const update = () => {
        const settings = checked('settings')
        if (!importing) {
          action.disabled = !options.querySelector(':checked')
          status.textContent = ''
        } else {
          action.disabled = !hasStudy && !result.bookmarks?.length && !settings
          const counts = [
            hasStudy ? `답변 ${entries}개 · 녹음 ${files.length}개 · 실전 ${result.sessions.length}회` : '',
            result.bookmarks?.length ? `북마크 ${result.bookmarks.length}개` : '',
          ].filter(Boolean)
          status.textContent =
            counts.join(' · ') +
            (settings
              ? ' 현재 AI 연결과 API 키가 교체됩니다. 신뢰하는 백업만 복원하세요.' +
                (encrypted ? ' 암호화된 키를 열려면 백업 당시 앱 공통 암호가 필요합니다.' : '')
              : '')
        }
      }
      options.onchange = update
      update()
    } catch {
      if (file === input?.files?.[0])
        status.textContent = input
          ? '파일을 읽을 수 없습니다. 이 앱에서 내보낸 .opic 파일인지 확인하세요.'
          : '브라우저에서 기록을 읽지 못했습니다.'
    }
  }
  if (input) input.onchange = preview
  else void preview()
  action.onclick = async () => {
    if (!data || action.disabled) return
    if (!importing) {
      try {
        const backup: Backup = selectedStudy(data, checked('audio'), checked('history'))
        if (checked('bookmarks')) backup.bookmarks = saved
        if (checked('settings'))
          backup.settings = { connections: connections.state, voice: read('voice', 'instant') }
        const link = document.createElement('a')
        link.download = 'opic-history-' + new Date().toISOString().slice(0, 10) + '.opic'
        link.href = URL.createObjectURL(packStudy(backup))
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 60000)
        dialog.close()
      } catch {
        status.textContent = '백업 파일을 만들 수 없습니다. 선택한 항목과 AI 연결 설정을 확인하세요.'
      }
      return
    }
    const replace = checked('overwrite')
    const preferences = checked('settings') ? data.settings : undefined
    const changes = []
    if (replace) changes.push('같은 시각의 기존 기록을 백업 내용으로 바꿉니다.')
    if (preferences) {
      const hosts = [...new Set(preferences.connections.profiles.map((p) => new URL(p.base).origin))]
      changes.push('현재 AI 연결과 API 키를 백업 설정으로 교체합니다.')
      if (preferences.connections.profiles.some((p) => p.plainKey))
        changes.push('백업에 포함된 평문 API 키는 이 브라우저에도 평문으로 저장됩니다.')
      if (hosts.length) changes.push('복원할 서버\n' + hosts.join('\n'))
    }
    if (changes.length && !confirm(changes.join('\n\n') + '\n\n이 작업은 되돌릴 수 없습니다. 계속할까요?'))
      return
    status.textContent = '백업을 불러오고 있습니다…'
    view.inert = true
    const prevent = (e: Event) => e.preventDefault()
    dialog.addEventListener('cancel', prevent)
    const messages: string[] = []
    try {
      if (data.answers.length || data.sessions.length) {
        const store = await openDatabase()
        const added = await mergeStudy(store, data, replace)
        const current = await changeStudyData(store)
        records = current.answers
        sessions = current.sessions
        if (exam) choose(bank[read('id', 0)] ?? bank[0])
        exam = null
        record = records.find((r) => r.date === record?.date) ?? records.find((r) => r.id === q.id)
        page = 'history'
        if (answered) refreshAnswered()
        const count = added.answers.length + added.sessions.length
        messages.push(
          count
            ? `답변 ${added.answers.length}개 · 실전 ${added.sessions.length}회 복원`
            : '모두 이미 저장된 기록입니다.',
        )
        if (!replace && count && count < data.answers.length + data.sessions.length)
          messages.push('중복 기록 제외')
      }
      if (data.bookmarks?.length) {
        const combined = [...new Set([...saved, ...data.bookmarks])]
        write('marks', combined)
        saved.splice(0, saved.length, ...combined)
        messages.push('북마크 병합')
      }
      if (preferences) {
        connections.restorePreferences(preferences.connections, preferences.voice)
        messages.push('앱 설정 복원')
      }
      dialog.close()
      render()
      $('.workspace').scrollTop = 0
      notice(messages.join(' · '))
    } catch {
      if (messages.length) render()
      status.textContent = [
        ...messages,
        '백업을 모두 불러오지 못했습니다. 저장 공간과 다른 탭의 변경 사항을 확인하세요.',
      ].join(' · ')
    } finally {
      dialog.removeEventListener('cancel', prevent)
      view.inert = false
    }
  }
}
function currentStudySource({ row, fingerprint }: StudySnapshot) {
  const exists = 'ids' in row ? sessions.includes(row) : records.includes(row)
  return exists && studySnapshot(row).fingerprint === fingerprint
}
async function applyStudyResult(
  sources: StudySnapshot[],
  result: Answer | Session,
  signal: AbortSignal,
  changed: Set<Answer | Session>,
  invalidateAnswer = false,
) {
  const current = () => !signal.aborted && sources.every(currentStudySource)
  if (!current()) return false
  const db = await openDatabase()
  const { saved, invalidated } = await commitStudyResult(db, sources, result, current, invalidateAnswer, signal)
  if (!saved) return false
  if (sources.every(currentStudySource)) {
    const row = sources[0].row
    clearFeedback(row)
    Object.assign(row, result)
    changed.add(row)
  }
  for (const date of invalidated) {
    const session = sessions.find((item) => item.date === date)
    if (session) {
      clearFeedback(session)
      changed.add(session)
    }
  }
  return true
}
function showStudyResult(changed: ReadonlySet<Answer | Session>) {
  if (answered && changed.size) refreshAnswered()
  if ($('.workspace').hidden) return
  if (page === 'practice' && panel === 'review' && record && changed.has(record)) {
    const field = $('textarea')
    const selection = field && document.activeElement === field
      ? [field.selectionStart, field.selectionEnd] as const : undefined
    replaceDetails($('.detail'))
    if (selection) {
      const answer = $('textarea')
      answer.focus({ preventScroll: true })
      answer.setSelectionRange(...selection)
    }
  } else if (
    (page === 'history' && changed.size) ||
    (page === 'exam' && exam?.done &&
      ((exam.session && changed.has(exam.session)) || exam.answers.some((r) => r && changed.has(r))))
  ) {
    render()
  }
}
async function run(task: StudyTask) {
  const batch = task.startsWith('batch')
  const isAI = task.endsWith('grade')
  const role = isAI ? 'ai' : 'stt'
  const answer = record
  const currentExam = exam
  const session = currentExam?.session
  const scope = studyScope(task, answer, session)
  const target = batch ? session : answer
  if (studyJobs.has(scope)) return notice('이 기록의 작업이 이미 등록되어 있습니다.')
  const selected = connections.state[role]
  if (task !== 'retime' && !selected) return settings(role)
  if (!target || (batch && !currentExam)) return
  const connection = config[role]
  const profile = connections.state.profiles.find((p) => p.id === selected?.id)
  if (task === 'grade' && !answer?.text.trim()) return notice('먼저 답변을 전사하거나 직접 입력하세요.')
  if (!batch && task !== 'grade' && !answer?.blob) return
  if (task === 'retime' && !answer?.original) return
  if (task === 'transcribe' && answer?.text &&
      !confirm('현재 답변과 이전 전사 원본을 새 전사 결과로 바꿀까요?')) return
  const attachment = isAI ? $('#includeAudio') : undefined
  const includeAudio = attachment?.checked && !attachment.disabled
  if (includeAudio && !batch && answer?.text !== answer?.original)
    return notice('녹음 분석은 원본으로 되돌리거나 음성 첨부를 해제하세요.')
  const audio = includeAudio ? (batch && currentExam ? examRecordings(currentExam) : answer?.blob) : null
  const items = batch && currentExam ? examEntries(currentExam) : [entry(q, answer, 1)]
  const source = studySnapshot(target)
  const answers = currentExam && batch
    ? currentExam.answers.flatMap((row, index) => row && currentExam.items[index].topic !== '자기소개'
      ? [{ snapshot: studySnapshot(row), number: index + 1, answer: { ...row } }]
      : [])
    : []
  const inputs = isAI && batch ? [source, ...answers.map((item) => item.snapshot)] : [source]
  const warmup = !batch && q.topic === '자기소개'
  const assessedBy = isAI ? [
    connection.name,
    connection.model,
    batch ? '실전 전사 원본' : answerSource(answer),
    Array.isArray(audio) && audio.length ? `녹음 ${audio.length}개 포함` : audio instanceof Blob ? '녹음 포함' : '음성 미첨부',
  ].join(' · ') : ''
  const savedAnswer = answer ? { ...answer } : undefined
  const savedTarget = { ...target }

  let key = profile ? connections.key(profile.id) : ''
  if (task !== 'retime' && profile?.needsKey && !key) {
    if (profile.protectedKey && !connections.unlocked) {
      if (!(await prepareAI('request', role))) return
      key = connections.key(profile.id)
    }
    if (!key) {
      notice(profile.protectedKey ? '이 연결의 API 키를 다시 등록하세요.' : '이 연결의 API 키를 다시 입력하세요.')
      return settings(role, profile.id)
    }
  }
  if (studyJobs.has(scope)) return
  const controller = new AbortController()
  const { signal } = controller
  const operation = isAI ? 'AI 채점' : task === 'retime' ? '단어 시간 찾기' : '음성 전사'
  const title = (batch ? '실전 시험' : 'Q' + pad((answer?.id ?? q.id) + 1)) + ' · ' + operation
  const job: StudyJob = {
    id: ++jobSequence, scope, task, title, status: '대기 중…', controller,
    local: task === 'retime' || (!isAI && connection.format === 'local'),
  }
  studyJobs.set(scope, job)
  showStudyJobs()
  showInlineJob(job)
  const progress: Progress = (status, percent) => {
    if (signal.aborted) return
    Object.assign(job, { status, percent })
    updateJobProgress(job)
  }
  const changed = new Set<Answer | Session>()
  const transcribeAnswer = async (snapshot: StudySnapshot, input: Answer, report: Progress) => {
    if (!input.blob || !currentStudySource(snapshot)) return false
    let metrics: Transcript['metrics']
    const text = await transcribe(connection, key, input.blob, signal, report, (m) => (metrics = m))
    signal.throwIfAborted()
    const result = { ...input, original: text, text, metrics, sttModel: connection.name + ' ' + connection.model }
    clearFeedback(result)
    return applyStudyResult([snapshot], result, signal, changed, true)
  }
  studyQueue = studyQueue.then(async () => {
    if (studyJobs.get(scope) !== job) return
    job.started = true
    let saved = false
    let failed = false
    try {
      signal.throwIfAborted()
      progress('준비 중…')
      if (!inputs.every(currentStudySource)) return
      if (isAI) {
        const result = await assess(connection, key, items, signal, { batch, audio, warmup, progress })
        signal.throwIfAborted()
        clearFeedback(savedTarget)
        Object.assign(savedTarget, { feedback: result.feedback, assessedBy })
        if (isAnswerLevel(result.level)) savedTarget.level = result.level
        saved = await applyStudyResult(inputs, savedTarget, signal, changed)
      } else if (task === 'retime' && savedAnswer?.blob && savedAnswer.original) {
        savedAnswer.metrics = await timeOriginal(savedAnswer.blob, savedAnswer.original, signal, progress)
        signal.throwIfAborted()
        clearFeedback(savedAnswer)
        saved = await applyStudyResult(inputs, savedAnswer, signal, changed, true)
      } else if (batch && session) {
        for (const { snapshot, answer: input, number } of answers) {
          signal.throwIfAborted()
          if (!sessions.includes(session)) break
          if (!input.blob || input.original) continue
          const update: Progress = (msg, percent) => progress(number + '번 · ' + msg, percent)
          update('전사 중…')
          saved = (await transcribeAnswer(snapshot, input, update)) || saved
        }
      } else if (savedAnswer) {
        saved = await transcribeAnswer(source, savedAnswer, progress)
      }
    } catch (e) {
      if (!signal.aborted) {
        failed = true
        notifyError(title, e)
      }
    } finally {
      studyJobs.delete(scope)
      showStudyJobs()
      showStudyResult(changed)
      const outcome = signal.aborted
        ? saved ? '일부 결과 저장 후 취소됨' : '취소됨'
        : failed ? '실패' : saved ? '완료' : '기록이 변경되어 저장하지 않음'
      showInlineJob(job, operation + ' · ' + outcome)
      if (!failed && (scope !== studyScope(task) || $('.workspace').hidden ||
          (batch ? page !== 'exam' : page !== 'practice' || panel !== 'review')))
        notice(title + ' · ' + outcome)
    }
  }).catch((error) => notifyError(title, error))
}
let displayedBlob: Blob | null | undefined
function render() {
  stopSpeech()
  const blob = page === 'practice' || (page === 'exam' && exam && !exam.done) ? record?.blob : null
  if (displayedBlob !== blob) {
    const old = objectURL
    if (old) setTimeout(() => URL.revokeObjectURL(old), 1500)
    displayedBlob = blob
    objectURL = null
  }
  const tag = {
    practice: 'practice-view',
    bank: 'question-list',
    exam: 'mock-exam',
    history: 'study-history',
  }[page]
  updateMenu()
  $('studio-header').connectedCallback()
  syncKeyLock()
  $('main').innerHTML = '<' + tag + '></' + tag + '>'
  mountReview()
  if (page === 'exam' && exam && !exam.done) tick()
}
function updateMenu() {
  const practice = page === 'practice'
  const running = exam && !exam.done
  $('studio-menu').update({
    파일: [
      ['recordfile', '녹음 파일 열기…', !practice],
      ['download', '현재 녹음 저장…', !practice || !record?.blob],
      ['backup', '학습 기록 내보내기…', !!running],
      ['loadhistory', '학습 기록 불러오기…', !!running],
      ['settings', '설정'],
    ],
    편집: [
      ['find', '문제 찾기…', !!running],
      ['copy', '현재 질문 복사', !practice],
      ['mark-' + q.id, saved.includes(q.id) ? '북마크 해제' : '북마크 추가', !practice],
      ['reset', '검색과 필터 초기화', !!running],
    ],
    보기: tabs.map(([id, , label]) => [id, (id === page ? '✓  ' : '') + t(label)]),
    학습: [
      ['picker', '문제 검색…', !practice],
      ['random', '랜덤 문제', !practice || matches().length < 2],
      ['translate', translation ? '해석 숨기기' : '해석 보기', !practice],
      ['example', '예시 답변', !practice],
      ['tip', '답변 해설', !practice],
      ['review', '전사 · AI 채점', !practice],
    ],
    도움말: [
      ['repository', 'Git 리포지토리'],
      ['issues', '이슈트래커'],
      ['privacy', '개인정보 처리'],
    ],
  })
}
// Keep the recorder mounted during in-place practice actions.
function replaceDetails(detail: HTMLElement) {
  detail.innerHTML = details()
  const grading = $('.grading-detail')
  grading.hidden = panel !== 'review'
  grading.innerHTML = answerGrading()
  mountReview()
}
function showPanel(next: string) {
  if ($('[data-action="sample"][data-speaking]')) stopSpeech()
  panel = next
  $('.answer-area').toggleAttribute('data-review', panel === 'review')
  for (const button of document.querySelectorAll<HTMLButtonElement>('.actions button')) {
    const active = button.dataset.action === panel
    button.classList.toggle('on', active)
    button.setAttribute('aria-expanded', String(active))
  }
  const detail = $('.detail')
  detail.hidden = !panel
  replaceDetails(detail)
  if (panel)
    detail.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
}
function syncBookmark(button: HTMLElement | undefined, id: number) {
  if (!button) return
  const marked = saved.includes(id)
  button.classList.toggle('marked', marked)
  button.setAttribute('aria-pressed', String(marked))
}
function refreshList(first = true) {
  if (first) listPage = 0
  $('#rows').innerHTML = rows()
  $('h2 small').textContent = matches().length + '문제'
}
document.addEventListener(
  'play',
  (e) => {
    if (e.target instanceof Element && e.target.matches('audio')) stopSpeech()
  },
  true,
)
document.addEventListener('input', ({ target }) => {
  const t = target as HTMLInputElement
  if (t.matches('#gradingPicker input')) return filterGradingModels(t.parentElement!)
  if (t.id === 'search') {
    search = t.value
    refreshList()
  }
  if (t.id === 'answer') {
    const newRecord = !record
    const edited = record ?? addAnswer()
    edited.text = t.value
    if (newRecord) {
      const choice = document.querySelector<HTMLSelectElement>('#answer-choice')!
      choice.innerHTML = answerOptions()
      choice.hidden = false
    }
    const attachment = $('#includeAudio')
    if (attachment) {
      attachment.disabled = edited.text !== edited.original
      if (attachment.disabled) attachment.checked = false
    }
    clearFeedback(edited)
    $('.feedback').textContent = ''
    $('#answerSource').textContent = answerSource()
    save()
  }
})
function chooseGradingModel(list: HTMLSelectElement) {
  if (!list.isConnected || list.selectedIndex < 0) return
  const model = list.value === '' ? null : gradingModels()[Number(list.value)]?.selection
  if (model === undefined) return
  try {
    connections.select('ai', model)
  } catch (error) {
    filterGradingModels($('#gradingPicker'))
    notifyError('채점 모델 선택', error)
    return
  }
  if (page === 'practice') replaceDetails($('.detail'))
  else render()
  $('#gradingTrigger')?.focus({ preventScroll: true })
}
document.addEventListener('change', ({ target }) => {
  if (target instanceof HTMLSelectElement && target.id === 'gradingModel') return chooseGradingModel(target)
  if (target instanceof HTMLSelectElement && target.id === 'answer-choice') {
    if (recorder || pending) {
      target.value = record ? String(record.date) : ''
      return
    }
    const next = target.value ? records.find((r) => r.id === q.id && r.date === Number(target.value)) : null
    if (target.value && !next) return
    record = next
    if (!next) panel = 'review'
    render()
    $('#answer-choice').focus({ preventScroll: true })
    return
  }
  const t = target as HTMLInputElement
  if (t.id === 'file' && t.files?.[0]) {
    const file = t.files[0]
    const player = new Audio(URL.createObjectURL(file))
    const question = q
    const previous = record
    const release = () => URL.revokeObjectURL(player.src)
    player.onerror = () => {
      release()
      notice('재생할 수 없는 오디오 파일입니다.')
    }
    player.onloadedmetadata = () => {
      release()
      if (q !== question || previous !== record || page !== 'practice' || pending || recorder) return
      addAnswer({
        seconds: Number.isFinite(player.duration) ? Math.round(player.duration) : 0,
        blob: file,
      })
      save()
      panel = 'review'
      render()
    }
  }
  if (t.id === 'pageNumber') {
    listPage = Math.max(0, Math.trunc(t.valueAsNumber || 1) - 1)
    refreshList(false)
  }
  if (t.id === 'speed') {
    speed = parseFloat(t.value)
    changeRate(speed)
    if (read('voice', 'instant') !== 'instant' && $('[data-speaking]'))
      notice('변경한 속도는 다음 재생부터 적용됩니다.')
  }
  if (t.id === 'topic' || t.id === 'type') {
    if (t.id === 'topic') topic = t.value
    else type = t.value
    refreshList()
  }
})
document.addEventListener('keydown', (e) => {
  if (e.isComposing || e.defaultPrevented || !(e.target instanceof HTMLElement)) return
  if (e.target.closest('#gradingPicker')) {
    const list = document.querySelector<HTMLSelectElement>('#gradingModel')!
    if (e.key === 'Enter') {
      e.preventDefault()
      chooseGradingModel(list)
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const visible = [...list.options].filter((option) => !option.hidden)
      const index = visible.findIndex((option) => option.selected)
      const next = visible[index + (e.key === 'ArrowDown' ? 1 : -1)]
      if (next) {
        next.selected = true
        next.scrollIntoView({ block: 'nearest' })
      }
    }
    return
  }
  if (e.key === 'Escape' && !deletingHistory) {
    const group = e.target.closest('.history-delete[data-confirming]')
    if (group) {
      showHistoryConfirmation(group, false).focus()
      return
    }
  }
  if (
    e.key === '/' &&
    !e.altKey &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.target.closest('input,textarea,select,[contenteditable]') &&
    page === 'practice' &&
    !$('studio-settings,dialog[open]')
  ) {
    e.preventDefault()
    $('studio-menu').close()
    void handle('picker')
    return
  }
  if (e.target.id === 'search' && e.key === 'Enter') {
    e.preventDefault()
    $('#rows .row button')?.click()
    return
  }
  if (e.target instanceof HTMLElement && e.target.id === 'pageNumber' && e.key === 'Enter') e.target.blur()
})
document.addEventListener('click', (e) => {
  const list = (e.target as Element).closest<HTMLSelectElement>('#gradingModel')
  if (list && e.target instanceof HTMLOptionElement) return chooseGradingModel(list)
  const target = (e.target as Element).closest<HTMLButtonElement>('button[data-action]')
  if (!target) return
  const action = target.dataset.action!
  if (target.closest('studio-header')) {
    const screen = $('studio-settings')
    if (screen) {
      screen.dispatchEvent(new Event('leave'))
      if (action === 'settings') return
    }
  }
  handle(action, target)
})
async function handle(action: string, target?: HTMLButtonElement): Promise<void> {
  const [id, n] = action.split('-')
  if (id === 'canceljob') {
    const job = [...studyJobs.values()].find((item) => item.id === +n)
    if (!job) return
    job.controller.abort()
    if (job.started) {
      job.status = '취소 중…'
      updateJobProgress(job)
    } else {
      studyJobs.delete(job.scope)
      showStudyJobs()
      showInlineJob(job, '대기 작업 취소됨')
    }
    return
  }
  if (id === 'keylock' && connections.configured()) {
    if (connections.unlocked) {
      connections.lock()
      syncKeyLock()
    } else await prepareAI('manual')
    return
  }
  const list = matches(),
    pos = list.indexOf(q)
  if (id === 'close') {
    $('dialog').close()
    return
  }
  if (pending) return notice('마이크 권한을 확인하세요.')
  if (recorder) return id === 'record' ? stopRecording() : notice('먼저 녹음을 정지하세요.')
  if (id === 'canceldelete') {
    if (target && !deletingHistory) showHistoryConfirmation(target.closest('.history-delete')!, false).focus()
    return
  }
  if ((id === 'delete' || id === 'forget') && target) return deleteHistory(target, +n, id === 'forget')
  if (id === 'start') {
    if (!(await prepareAI('exam'))) return
  } else if (page === 'practice' && ['record', 'redo', 'recordfile', 'import'].includes(id)) {
    if (!(await prepareAI('practice'))) return
  }
  if (id === 'criteria')
    return modal(`<section class="assessment-guide"><h2>${t('평가 기준')}</h2>
  <h3>IM 세부 등급</h3>
  <p>국내 OPIc은 IM을 세 단계로 나눕니다. 공개 자료에서 단계별 공식 판정선을 확인할 수 없어 아래 기준으로 추정합니다.</p>
  <dl>${Object.entries(imBands)
    .map(([code, desc]) => `<dt>${code}</dt><dd>${esc(desc)}</dd>`)
    .join('')}</dl>
  <p>이웃 등급과 구분할 근거가 부족하면 IM으로 표시합니다. 단일 답변에서는 해당 질문에 드러난 특징만 평가합니다.</p>
  <details><summary>응시 사례와 반영 방식</summary>
  <p>응시자가 직접 작성한 후기입니다. 공식 채점 사유나 검증된 등급별 표본으로 보기는 어렵습니다.</p>
  <ul>
    <li><a href="https://gall.dcinside.com/mgallery/board/view/?id=opic&amp;no=31264" target="_blank" rel="noopener noreferrer">IM1 후기 ↗</a>답변을 길게 했지만 중심 내용이 분산됐다고 돌아봤습니다. 문장 수보다 요지와 세부 정보의 관계를 봅니다.</li>
    <li><a href="https://gall.dcinside.com/mgallery/board/view/?id=opic&amp;no=48027" target="_blank" rel="noopener noreferrer">IM1에서 IM2로 바뀐 후기 ↗</a>답변 시간은 비슷했지만 두 번째 시험에서 흐름을 더 잘 이어 갔다고 했습니다. 특정 롤플레이 한 문제로 전체 등급을 정하지 않습니다.</li>
    <li><a href="https://gall.dcinside.com/mgallery/board/view/?id=opic&amp;no=51301" target="_blank" rel="noopener noreferrer">IM3 후기 ↗</a>돌발 질문에 아는 표현을 조합해 답했고 문법 실수도 있었다고 했습니다. 실수가 의미 전달에 미친 영향을 살핍니다.</li>
    <li><a href="https://gall.dcinside.com/mgallery/board/view/?id=opic&amp;no=51647&amp;page=1" target="_blank" rel="noopener noreferrer">AL 답변 복기 ↗</a>시험 후 재녹음한 답변에 필러와 문장 재시작이 많았고, 한 문항은 질문을 잘못 들었다고 합니다. 해당 문항에서 놓친 요구와 다른 문항에서 보여 준 수행을 구분합니다. 필러의 가점 효과나 허용되는 실수 횟수는 이 사례로 판단할 수 없습니다.</li>
  </ul></details>
  <details><summary>필러를 많이 쓰면 유리한가요?</summary>
  <p>ACTFL은 유창성이 이해에 미치는 영향을 종합적으로 봅니다. 필러 횟수에 따른 가점이나 감점은 공개 기준에서 확인되지 않습니다. “Well, let me think” 뒤에 구체적인 설명을 이어 갔다면 자연스러운 연결로 볼 수 있습니다. 반대로 문장 중간에 같은 말을 반복하다 핵심이 끊겼다면 그 부분을 다시 들어 보세요.</p>
  <p>0.8초는 녹음을 찾아 듣기 위한 기준입니다. 단어 시간은 전사 모델의 추정치이고, 음량만으로는 침묵과 작은 목소리를 구분하기 어렵습니다. 필러 후보는 전사에 남은 표현만 표시합니다.</p>
  <a href="https://www.actfl.org/assessments/postsecondary-assessments/oral-proficiency-interview-computer-opic" target="_blank" rel="noopener">ACTFL 평가 요소</a>
  <a href="https://www.cambridge.org/core/journals/applied-psycholinguistics/article/abs/effect-of-pause-location-on-perceived-fluency/D8EF194FCD2C5FBF0D6BA49EF6F0624E" target="_blank" rel="noopener">쉼의 위치와 유창성 인식 연구</a></details>
  <details><summary>오픽노잼 강의를 어떻게 참고하나요?</summary>
  <p>핵심부터 말하거나 한 장면을 자세히 설명하는 방법을 연습 제안과 예시 답변에 활용합니다. 강사 개인의 조언이며 답변 순서, 감정 표현이나 필러 사용 여부로 가감점하지 않습니다.</p>
  <a href="${playlist}" target="_blank" rel="noopener noreferrer">오픽노잼 AL 시리즈 ↗</a></details>
  <details><summary>공통 채점 지침 전문</summary><p class="feedback">${esc(rubric)}</p></details>
  <a target="_blank" rel="noopener noreferrer" href="https://pf.kakao.com/_Edbxgd">한국 OPIc 주관사 채널 ↗</a>
  <p>이 앱은 시험에서 서로 다른 유형 2개 이상, 답변 3개 이상과 서로 다른 문항의 원문 인용 2개 이상을 요구합니다. 연습용 보류 조건이며 공식 기준이 아닙니다.</p>
  <a target="_blank" rel="noopener noreferrer" href="https://www.actfl.org/assessments/postsecondary-assessments/oral-proficiency-interview-computer-opic">ACTFL 평가 요소 ↗</a></section>`)
  if (id === 'restore' && record?.original) {
    record.text = record.original
    clearFeedback(record)
    save()
    return showPanel('review')
  }
  if (id === 'batchstt' || id === 'batchgrade') return run(id)
  if (id === 'session') {
    const session = sessions.find((s) => s.date === +n)
    if (!session) return
    exam = {
      done: true,
      session,
      index: 0,
      end: 0,
      plays: 0,
      items: session.ids.map((id) => bank[id]),
      answers: session.dates.map((date) => records.find((r) => r.date === date)),
    }
    page = 'exam'
    return render()
  }
  if (id === 'backup' || id === 'loadhistory') return studyTransfer(id === 'loadhistory')
  if (id === 'copy') {
    try {
      await navigator.clipboard.writeText(q.en)
      notice('질문을 복사했습니다.')
    } catch {
      notice('클립보드 권한을 확인하세요.')
    }
    return
  }
  if (id === 'recordfile') {
    if (panel !== 'review') showPanel('review')
    return $('#file').click()
  }
  if (id === 'download') return $('.answer-tools a')?.click()
  if (id === 'find' && page === 'practice') return handle('picker')
  if (id === 'find') {
    if (page !== 'bank') await handle('bank')
    $('#search')?.focus()
    return
  }
  if (id === 'backpage' || id === 'forwardpage') {
    listPage += id === 'backpage' ? -1 : 1
    refreshList(false)
    return
  }
  if (id === page && !exam?.done) return
  if (tabs.some((t) => t[0] === id)) {
    if (exam && !exam.done) {
      if (id === 'exam') return
      if (!confirm('시험을 종료할까요? 녹음은 학습 기록에 남습니다.')) return
    }
    if (exam) {
      choose(bank[read('id', 0)])
      exam = null
      reset()
    }
    if (id === 'practice' && !matches().includes(q)) {
      if (list.length) choose(list[0])
      else reset()
    }
    page = id
    $('.workspace').scrollTop = 0
    if (id === 'bank' && answered) refreshAnswered()
  }
  if (id === 'import') return $('#file').click()
  if (id === 'repository' || id === 'issues') {
    const repository = 'https://github.com/ShapeLayer/train-opic'
    window.open(id === 'issues' ? repository + '/issues' : repository, '_blank', 'noopener,noreferrer')
    return
  }
  if (id === 'privacy') return settings('privacy')
  if (id === 'settings') return settings()
  if (id === 'picker') {
    previousFilters = { topic, type, search, onlySaved, answered, listPage }
    if (answered) refreshAnswered()
    modal('<question-list></question-list>')
    $('#search').focus()
    $('#search').select()
    return
  }
  if (['only', 'reset', 'unanswered'].includes(id)) {
    listPage = 0
    if (id === 'reset') reset()
    else if (id === 'unanswered') {
      if (answered) answered = null
      else refreshAnswered()
    } else onlySaved = !onlySaved
    if ($('question-list')) {
      $('#search').value = search
      $('#topic').value = topic
      $('#type').value = type
      for (const [action, active] of [
        ['only', onlySaved],
        ['unanswered', !!answered],
      ] as const) {
        const button = $('question-list [data-action="' + action + '"]')
        button.classList.toggle('on', active)
        button.setAttribute('aria-pressed', String(active))
      }
      return refreshList()
    }
    if (page === 'practice') syncPracticeList()
    return
  }
  if (id === 'mark') {
    const index = saved.indexOf(+n)
    if (index < 0) saved.push(+n)
    else saved.splice(index, 1)
    write('marks', saved)
    if ($('dialog[open] #rows') || page === 'bank') {
      if (onlySaved) return refreshList(false)
      return syncBookmark(target, +n)
    }
    if (!matches().includes(q)) reset()
    return syncPracticeList()
  }
  if (id === 'q' || id === 'open') {
    previousFilters = null
    $('dialog').close()
    const r = id === 'open' ? records.find((a) => a.date === +n) : null
    const fromExam = !!exam
    const next = bank[r ? r.id : +n]
    if (exam || !list.includes(next)) reset()
    exam = null
    choose(next, r)
    if (fromExam && !r) record = null
  }
  if (id === 'prev' || id === 'next') choose(list[pos + (id === 'prev' ? -1 : 1)])
  if (id === 'random' && list.length > 1)
    choose(list[(pos + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length])
  if (id === 'translate') {
    translation = !translation
    $('#translation').hidden = !translation
    const button = $('[data-action="translate"]')
    button.lastChild!.textContent = translation ? '해석 숨기기' : '해석 보기'
    return updateMenu()
  }
  if (['example', 'tip', 'review'].includes(id)) return showPanel(panel === id ? '' : id)
  if (id === 'record' || id === 'redo') return startRecording()
  if (target && (id === 'sample' || id === 'listen')) {
    return speak(id === 'sample' ? q.sample : q.en, target)
  }
  if (id === 'retime' || id === 'transcribe' || id === 'grade') return run(id)
  if (id === 'start') {
    const count = +$('#length').value as 3 | 5 | 15,
      pool = bank.filter((b) => b.topic !== '자기소개')
    const items = []
    if (count === 15) items.push(bank.find((b) => b.topic === '자기소개')!)
    const cycle = ['묘사', '경험', '롤플레이', '비교', '의견', '일상']
    for (let i = 0; items.length < count; i++) {
      const candidates = pool.filter((b) => b.type === cycle[i % cycle.length])
      const choices = candidates.length ? candidates : pool
      const picked = choices[Math.floor(Math.random() * choices.length)]
      items.push(picked)
      pool.splice(pool.indexOf(picked), 1)
    }
    exam = {
      items,
      index: 0,
      answers: [],
      plays: 0,
      end: Date.now() + { 15: 40, 5: 12, 3: 6 }[count] * 60000,
    }
    q = items[0]
    record = null
  }
  if (id === 'reveal' && target) {
    target.outerHTML = '<p lang="en">' + q.en + '</p>'
    return
  }
  if (id === 'advance' && exam && !exam.done) {
    if (!record && !confirm('녹음 없이 넘어갈까요?')) return
    if (exam.index === exam.items.length - 1) return finish()
    exam.answers[exam.index] = record
    exam.plays = 0
    q = exam.items[++exam.index]
    record = null
  }
  if (id === 'again') {
    exam = null
    reset()
    choose(bank[read('id', 0)])
    page = 'exam'
  }
  if (id === 'end') {
    if (confirm('지금 시험을 종료할까요?')) finish()
    return
  }
  render()
}
customElements.define(
  'opic-studio',
  class extends HTMLElement {
    async connectedCallback() {
      this.innerHTML =
        '<div class="studio-top"><studio-menu></studio-menu><studio-header></studio-header><div id="study-jobs" aria-label="백그라운드 작업" hidden></div></div><div class="workspace"><main></main></div><dialog></dialog><div id="notice" role="status"></div>'
      syncKeyLock()
      $('studio-menu').addEventListener('command', (e) => {
        const command = (e as CustomEvent<string>).detail
        const locale = command.startsWith('locale-') ? command.slice(7) : null
        if (!isLocale(locale)) {
          const screen = $('studio-settings')
          if (screen && !['settings', 'privacy', 'repository', 'issues'].includes(command))
            screen.dispatchEvent(new Event('leave'))
          return void handle(command)
        }
        setLocale(locale)
        document.querySelector<HTMLElement>('.locale-menu summary')?.focus({ preventScroll: true })
      })
      const applyLocale = () => {
        document.documentElement.lang = currentLocale()
        document.title = t('OPIc 영어 말하기 연습')
        if (recorder || pending) {
          $('studio-header').connectedCallback()
          syncKeyLock()
          updateMenu()
        } else render()
      }
      localeEvents.addEventListener('change', applyLocale)
      document.documentElement.lang = currentLocale()
      document.title = t('OPIc 영어 말하기 연습')
      $('dialog').onclose = () => {
        $('dialog').replaceChildren()
        if (previousFilters) {
          const prior = previousFilters
          previousFilters = null
          ;({ topic, type, search, onlySaved, answered, listPage } = prior)
          if (onlySaved && !saved.includes(q.id)) reset()
          syncPracticeList()
        }
      }
      const whisper = connections.state.stt?.local
      if (whisper) prepareWhisper(whisper)
      try {
        records = (await db('getAll')).reverse()
        sessions = (await db('getAll', undefined, 'sessions')).reverse()
      } catch {
        notice('이 브라우저에서 학습 기록을 불러올 수 없습니다.')
      }
      choose(q)
      render()
      if (location.hash === '#privacy') settings('privacy')
      if (!localStorage.getItem('opic-defer-voice')) prepareVoice(read('voice', 'instant'))
    }
  },
)
