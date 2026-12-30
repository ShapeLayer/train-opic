import { downloads, downloadEvents, dismissDownload } from '../storage/downloads.ts'
import { esc, icon } from './ui.ts'

class StudioNotifications extends HTMLElement {
  private draw = () => {
    this.toggleAttribute('data-items', downloads.size > 0)
    const panel = this.querySelector<HTMLElement>('[popover]')!
    if (!this.querySelector('.bell[aria-expanded="true"]')) return
    const list = panel.querySelector('.notification-list')!
    const focused = document.activeElement instanceof HTMLButtonElement && list.contains(document.activeElement)
      ? document.activeElement.dataset.dismiss : undefined
    list.innerHTML = [...downloads.values()].reverse().map(({ id, title, status, percent, state }) =>
      `<div class="download-item" data-state="${state}">
        ${icon(state === 'complete' ? 'check' : state === 'error' ? 'alert-circle' : 'download')}
        <div><strong>${esc(title)}</strong><p>${esc(status)}${state === 'active' && percent != null ? ' · ' + percent + '%' : ''}</p></div>
        ${state === 'active' ? '' : `<button type="button" data-dismiss="${esc(id)}" aria-label="${esc(title)} 알림 삭제">${icon('x', 16)}</button>`}
        ${state === 'error' ? '' : `<progress aria-label="${esc(title)}" max="100" ${percent == null ? '' : 'value="' + percent + '"'}></progress>`}
      </div>`,
    ).join('') || `<div class="notification-empty">${icon('bell', 26)}알림이 없습니다.</div>`
    if (focused) (list.querySelector<HTMLButtonElement>(`[data-dismiss="${CSS.escape(focused)}"]`) ?? panel).focus()
  }
  connectedCallback() {
    this.innerHTML = `<button type="button" class="bell" aria-label="알림" aria-expanded="false">${icon('bell', 19)}</button>
      <section popover="auto" tabindex="-1" aria-label="알림"><h2>알림</h2><div class="notification-list"></div></section>`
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
      const id = (event.target as Element).closest('button')?.dataset.dismiss
      if (id) dismissDownload(id)
    }
    downloadEvents.addEventListener('change', this.draw)
    this.draw()
  }
  disconnectedCallback() {
    downloadEvents.removeEventListener('change', this.draw)
  }
}
customElements.define('studio-notifications', StudioNotifications)
