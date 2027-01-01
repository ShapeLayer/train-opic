import { downloads, downloadEvents, dismissDownload } from '../storage/downloads.ts'
import { APIError } from '../ai/api-errors.ts'
import { highlightJson } from './json-code.ts'
import { esc, icon } from './ui.ts'

type ErrorNotice = { summary: string; explanation: string; error: unknown }
const errors = new Map<string, ErrorNotice>()
const errorEvents = new EventTarget()
let nextErrorId = 0

function describe(error: unknown): [string, string] {
  if (!(error instanceof APIError)) return ['작업 실패', '설정과 입력을 확인한 뒤 다시 시도하세요.']
  if (error.kind === 'network')
    return ['서버 연결 실패', '서버가 꺼져 있거나 API 주소 또는 네트워크에 문제가 있을 수 있습니다. 브라우저가 CORS, 인증서 또는 리디렉션으로 요청을 차단한 경우 개발자 도구의 콘솔에서 원인을 확인할 수 있습니다.']
  if (error.kind === 'format')
    return ['응답 형식 오류', '서버가 선택한 API 프로토콜의 응답 형식과 다른 데이터를 반환했습니다. API 경로와 프로토콜을 확인하세요.']
  switch (error.status) {
    case 400:
    case 422:
      return ['잘못된 요청', '선택한 모델이 요청 형식이나 입력 옵션을 지원하는지 확인하세요.']
    case 401:
    case 403:
      return ['인증 또는 권한 오류', 'API 키가 유효한지, 선택한 모델에 접근할 권한이 있는지 확인하세요.']
    case 402:
      return ['결제 또는 잔액 확인 필요', '제공업체의 결제 상태와 남은 크레딧을 확인하세요.']
    case 404:
    case 405:
      return ['API 경로 또는 모델을 사용할 수 없음', '제공업체가 해당 경로, 요청 방식, 모델을 지원하는지 확인하세요.']
    case 408:
    case 504:
      return ['응답 시간 초과', '서버가 제한 시간 안에 응답하지 못했습니다. 잠시 후 다시 시도하거나 입력을 줄여 보세요.']
    case 413:
    case 415:
      return ['입력 크기 또는 형식 오류', '녹음이나 첨부 파일의 크기와 형식이 서버 제한에 맞는지 확인하세요.']
    case 429:
      return ['요청 한도 초과', '잠시 후 다시 시도하고 제공업체의 사용량 한도나 남은 크레딧을 확인하세요.']
    default:
      return (error.status ?? 0) >= 500
        ? ['서버 오류', '제공업체 서버나 게이트웨이에 일시적인 문제가 있을 수 있습니다. 잠시 후 다시 시도하세요.']
        : ['API 요청 실패', '서버가 오류를 반환했습니다. 아래 응답에서 제공업체가 보낸 메시지를 확인하세요.']
  }
}

function errorDetails({ explanation, error }: ErrorNotice) {
  const api = error instanceof APIError ? error : undefined
  const message = api?.detail ?? (error instanceof Error ? error.message : String(error))
  const response = api?.response
  const raw = api?.raw
  const metadata = response
    ? `<dl><dt>HTTP 상태</dt><dd>${response.status}${response.statusText ? ' ' + esc(response.statusText) : ''}</dd>
      <dt>메시지</dt><dd>${esc(message)}</dd></dl>`
    : message ? `<p class="error-message">${esc(message)}</p>` : ''
  return `<details class="notification-details">
    <summary class="error-details-link"><span>자세히 보기${icon('chevron-right', 14)}</span><span>접기</span></summary>
    <div class="notification-details-body">
      <p>${esc(explanation)}</p>
      ${raw?.trim() ? `<div class="notification-response">
        <h3>응답 원문</h3>${metadata}
        <pre tabindex="0"><code>${highlightJson(raw)}</code></pre>
        ${api?.truncated ? '<small>응답이 길어 처음 65,536자만 표시합니다.</small>' : ''}
      </div>` : metadata}
    </div>
  </details>`
}

export function notifyError(operation: string, error: unknown) {
  const id = 'error-' + ++nextErrorId
  const [reason, explanation] = describe(error)
  const summary = operation + ' · ' + reason
  const entry = { summary, explanation, error }
  errors.set(id, entry)
  errorEvents.dispatchEvent(new Event('change'))

  let stack = document.querySelector('.error-toast-stack')
  if (!stack) {
    stack = document.createElement('div')
    stack.className = 'error-toast-stack'
    const host = document.querySelector('.studio-top') ?? document.body
    host.append(stack)
  }
  const toast = document.createElement('div')
  toast.className = 'error-toast'
  toast.dataset.errorToast = id
  toast.innerHTML = `<div role="alert">${esc(summary)}</div>
    <button type="button" class="error-toast-close" aria-label="토스트 알림 닫기" title="닫기">${icon('x', 14)}</button>
    ${errorDetails(entry)}`
  const details = toast.querySelector('details')!
  const close = toast.querySelector<HTMLButtonElement>('.error-toast-close')!
  let timer: ReturnType<typeof setTimeout>
  const dismiss = () => {
    clearTimeout(timer)
    toast.remove()
  }
  const expire = () => {
    clearTimeout(timer)
    timer = setTimeout(dismiss, 8000)
  }
  const pause = () => clearTimeout(timer)
  const resume = () => queueMicrotask(() => {
    if (toast.isConnected && !details.open && !toast.matches(':hover, :focus-within')) expire()
  })
  close.onclick = (event) => {
    dismiss()
    if (event.detail === 0) {
      const next = stack.querySelector<HTMLButtonElement>('.error-toast-close') ??
        document.querySelector<HTMLButtonElement>('studio-header .bell')
      next?.focus()
    }
  }
  toast.addEventListener('mouseenter', pause)
  toast.addEventListener('focusin', pause)
  toast.addEventListener('mouseleave', resume)
  toast.addEventListener('focusout', resume)
  details.addEventListener('toggle', () => {
    if (details.open) pause()
    else resume()
  })
  stack.prepend(toast)
  expire()
}

class StudioNotifications extends HTMLElement {
  private draw = () => {
    this.toggleAttribute('data-items', downloads.size + errors.size > 0)
    const panel = this.querySelector<HTMLElement>('[popover]')!
    if (!this.querySelector('.bell[aria-expanded="true"]')) return
    const errorList = panel.querySelector('.notification-errors')!
    const downloadList = panel.querySelector('.notification-downloads')!
    const focused = document.activeElement
    const dismiss = focused instanceof HTMLButtonElement && downloadList.contains(focused)
      ? focused.dataset.dismiss : undefined
    const rendered = new Set<string>()
    for (const item of errorList.querySelectorAll<HTMLElement>('[data-error-id]')) {
      const id = item.dataset.errorId!
      if (errors.has(id)) rendered.add(id)
      else item.remove()
    }
    for (const [id, entry] of errors) {
      if (rendered.has(id)) continue
      errorList.insertAdjacentHTML('afterbegin', `<div class="notification-error" data-error-id="${id}">
        ${icon('alert-circle')}
        <p>${esc(entry.summary)}</p>
        <button type="button" data-dismiss-error="${id}" aria-label="${esc(entry.summary)} 알림 삭제">${icon('x', 16)}</button>
        ${errorDetails(entry)}
      </div>`)
    }
    downloadList.innerHTML = [...downloads.values()].reverse().map(({ id, title, status, percent, state }) =>
      `<div class="download-item" data-state="${state}">
        ${icon(state === 'complete' ? 'check' : state === 'error' ? 'alert-circle' : 'download')}
        <div><strong>${esc(title)}</strong><p>${esc(status)}${state === 'active' && percent != null ? ' · ' + percent + '%' : ''}</p></div>
        ${state === 'active' ? '' : `<button type="button" data-dismiss="${esc(id)}" aria-label="${esc(title)} 알림 삭제">${icon('x', 16)}</button>`}
        ${state === 'error' ? '' : `<progress aria-label="${esc(title)}" max="100" ${percent == null ? '' : 'value="' + percent + '"'}></progress>`}
      </div>`,
    ).join('')
    panel.querySelector<HTMLElement>('.notification-empty')!.hidden = errors.size + downloads.size > 0
    if (dismiss) (downloadList.querySelector<HTMLElement>(`[data-dismiss="${CSS.escape(dismiss)}"]`) ?? panel).focus()
    else if (focused && !focused.isConnected) panel.focus()
  }
  connectedCallback() {
    this.innerHTML = `<button type="button" class="bell" aria-label="알림" aria-expanded="false">${icon('bell', 19)}</button>
      <section popover="auto" tabindex="-1" aria-label="알림"><h2>알림</h2>
        <div class="notification-errors"></div><div class="notification-downloads"></div>
        <div class="notification-empty">${icon('bell', 26)}알림이 없습니다.</div>
      </section>`
    const button = this.querySelector('button')!
    const panel = this.querySelector<HTMLElement>('[popover]')!
    button.popoverTargetElement = panel
    panel.onbeforetoggle = (event) => {
      const opening = event.newState === 'open'
      button.setAttribute('aria-expanded', String(opening))
      if (opening) {
        const rect = button.getBoundingClientRect()
        panel.style.top = rect.bottom + 10 + 'px'
        panel.style.right = 'clamp(8px, ' + (window.innerWidth - rect.right - 60) + 'px, 100vw - 384px)'
        this.draw()
      }
    }
    panel.onclick = (event) => {
      const action = (event.target as Element).closest('button')?.dataset
      if (action?.dismiss) dismissDownload(action.dismiss)
      if (action?.dismissError && errors.delete(action.dismissError)) {
        document.querySelector(`[data-error-toast="${CSS.escape(action.dismissError)}"]`)?.remove()
        errorEvents.dispatchEvent(new Event('change'))
      }
    }
    downloadEvents.addEventListener('change', this.draw)
    errorEvents.addEventListener('change', this.draw)
    this.draw()
  }
  disconnectedCallback() {
    downloadEvents.removeEventListener('change', this.draw)
    errorEvents.removeEventListener('change', this.draw)
  }
}
customElements.define('studio-notifications', StudioNotifications)
