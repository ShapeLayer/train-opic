import { modelTitle } from './model-storage.ts'
import { downloadEvents, downloads, voiceDownloading } from './downloads.ts'
import { showOverlay } from '../ui/overlay.ts'
import { icon } from '../ui/ui.ts'
import { size, storageRows, summary, type ModelRow } from './cache-view.ts'
import type { Removal, StudyData } from './study-data.ts'

export type StudyManager = (remove?: Removal) => Promise<StudyData>
interface Manager {
  study: StudyManager
  models: () => Promise<ModelRow[]>
  settings: () => number
  reset: () => void
  voiceStatus: () => string | number
}

export class StudyStorage extends HTMLElement {
  private events = new AbortController()
  disconnectedCallback() {
    this.events.abort()
  }
  async manage(manager: Manager) {
    this.innerHTML = `<div class="cache-card">
   <button class="refresh-storage" type="button">${icon('refresh-cw', 16)}새로고침</button>
   <div class="cache-content"></div>
  </div>
  <p role="status" tabindex="-1"></p>
  <p class="model-hint">학습 기록과 앱 설정 용량은 추정치입니다. 현재 선택한 Whisper 모델은 다음 접속 시, 다른 모델은 다음 사용 시 다시 다운로드합니다.</p>
  <dialog aria-labelledby="study-title" aria-describedby="study-warning">
    <h2 id="study-title"></h2><p class="chosen"></p><p id="study-warning"></p>
    <div class="form-buttons"><button type="button" class="cancel-study">취소</button>
    <button type="button" class="confirm-reset">영구 삭제</button></div>
  </dialog>`
    const status = this.querySelector<HTMLElement>('[role=status]')!
    const content = this.querySelector<HTMLElement>('.cache-content')!
    const refresh = this.querySelector<HTMLButtonElement>('.refresh-storage')!
    const dialog = this.querySelector('dialog')!
    const confirm = dialog.querySelector<HTMLButtonElement>('.confirm-reset')!
    const cancel = dialog.querySelector<HTMLButtonElement>('.cancel-study')!
    let busy = false,
      pending = false
    let selection = new Set<string>()
    const load = async (notice = '', removed: string[] = []) => {
      busy = true
      refresh.disabled = content.inert = true
      status.textContent = '용량 확인 중…'
      const [study, cache, settings] = await Promise.allSettled([
        Promise.resolve().then(() => manager.study()),
        Promise.resolve().then(() => manager.models()),
        Promise.resolve().then(() => manager.settings()),
      ])
      if (!this.isConnected) return
      const warnings: string[] = []
      if (study.status === 'rejected')
        warnings.push(
          study.reason?.name === 'Error' ? study.reason.message : '녹음과 학습 기록을 읽지 못했습니다.',
        )
      if (cache.status === 'rejected')
        warnings.push('모델 캐시를 읽지 못했습니다. 사이트 저장 권한을 확인하세요.')
      if (settings.status === 'rejected') warnings.push('앱 설정을 읽지 못했습니다.')
      const models = cache.status === 'fulfilled' ? cache.value : null
      if (models?.some((m) => removed.includes(m.id)))
        warnings.push('모델 캐시가 남아 있습니다. 다른 탭의 다운로드를 확인하세요.')
      const rows = storageRows(
        study.status === 'fulfilled' ? study.value : null,
        models,
        settings.status === 'fulfilled' ? settings.value : null,
      )
      content.innerHTML = summary(rows)
      const inputs = [...content.querySelectorAll<HTMLInputElement>('.cache-row input')]
      const all = content.querySelector<HTMLInputElement>('[name=all]')!
      const remove = content.querySelector('button')!
      for (const input of inputs) input.checked = !input.disabled && selection.has(input.name)
      function sync() {
        const available = inputs.filter((el) => !el.disabled)
        selection = new Set(available.filter((el) => el.checked).map((el) => el.name))
        all.disabled = !available.length
        all.checked = !!available.length && available.length === selection.size
        all.indeterminate = selection.size > 0 && !all.checked
        remove.disabled = !selection.size
        const bytes = rows.reduce((sum, r) => sum + (selection.has(r.id) ? r.bytes : 0), 0)
        content.querySelector('.storage-actions small')!.textContent = selection.size
          ? `${selection.size}개 · ${size(bytes)}`
          : ''
      }
      content.onchange = (e) => {
        if (e.target === all) for (const input of inputs) input.checked = !input.disabled && all.checked
        sync()
      }
      const display = () => {
        const progress = manager.voiceStatus()
        const downloading = typeof progress === 'number'
        for (const input of inputs) {
          const model = models?.find((m) => m.id === input.name)
          if (!model) continue
          input.disabled = model.voice
            ? downloading || voiceDownloading()
            : downloads.get(input.name)?.state === 'active'
          if (input.disabled) input.checked = false
        }
        sync()
        status.classList.toggle('form-error', !!warnings.length)
        status.textContent = [notice, ...warnings, downloading ? modelTitle('kokoro') + ' 준비 중 · ' + progress + '%' : '']
          .filter(Boolean)
          .join(' ')
      }
      remove.onclick = () => {
        const chosen = rows.filter((r) => selection.has(r.id))
        if (!chosen.length) return
        const audio = selection.has('audio'),
          history = selection.has('history'),
          reset = selection.has('settings')
        const targets = models?.filter((m) => selection.has(m.id)) ?? []
        dialog.querySelector('h2')!.textContent = `선택한 ${chosen.length}개 항목을 삭제할까요?`
        dialog.querySelector('.chosen')!.textContent = chosen.map((r) => r.title).join(' · ')
        dialog.querySelector('#study-warning')!.textContent = [
          audio ? '저장된 녹음 파일이 모두 삭제됩니다.' : '',
          history ? '답변, 전사문, 분석, 채점과 실전 결과가 모두 삭제됩니다.' : '',
          targets.length ? '현재 선택한 Whisper 모델은 다음 접속 시, 다른 모델은 다음 사용 시 다시 다운로드합니다.' : '',
          reset ? 'AI 연결과 저장된 API 키가 삭제되고 전사, 채점, 읽기 및 오디오 장치 설정이 초기화됩니다.' : '',
          '이 작업은 되돌릴 수 없습니다.',
        ]
          .filter(Boolean)
          .join(' ')
        confirm.onclick = async () => {
          busy = true
          confirm.disabled = cancel.disabled = true
          dialog.oncancel = (e) => e.preventDefault()
          confirm.textContent = '삭제 중…'
          const failed: string[] = []
          const removed: string[] = []
          if (audio || history) {
            try {
              await manager.study({ audio, history })
            } catch {
              failed.push(...chosen.filter((r) => r.id === 'audio' || r.id === 'history').map((r) => r.title))
            }
          }
          for (const model of targets) {
            try {
              await model.remove()
              removed.push(model.id)
            } catch {
              failed.push(model.title)
            }
          }
          if (reset) {
            try {
              manager.reset()
            } catch {
              failed.push('앱 설정')
            }
          }
          selection.clear()
          dialog.oncancel = null
          confirm.disabled = cancel.disabled = false
          confirm.textContent = '영구 삭제'
          dialog.close()
          await load(
            failed.length
              ? failed.join(', ') + ' 삭제에 실패했습니다. 남은 항목을 확인하세요.'
              : '선택한 항목을 삭제했습니다.',
            removed,
          )
          status.focus({ preventScroll: true })
        }
        showOverlay(dialog)
      }
      busy = refresh.disabled = content.inert = false
      onProgress = display
      display()
      if (pending) {
        pending = false
        await load(notice, removed)
      }
    }
    let onProgress = () => {}
    const reload = () => {
      if (busy || dialog.open) pending = true
      else void load()
    }
    window.addEventListener(
      'voice-status',
      () => {
        const state = manager.voiceStatus()
        if (state === 'idle') return
        if (typeof state === 'number') {
          if (!busy && !dialog.open) onProgress()
        } else reload()
      },
      { signal: this.events.signal },
    )
    downloadEvents.addEventListener('settled', reload, { signal: this.events.signal })
    downloadEvents.addEventListener('change', () => {
      if (!busy && !dialog.open) onProgress()
    }, { signal: this.events.signal })
    dialog.onclose = () => {
      if (!busy) {
        if (pending) {
          pending = false
          reload()
        } else onProgress()
      }
    }
    cancel.onclick = () => dialog.close()
    refresh.onclick = reload
    await load()
  }
}
customElements.define('study-storage', StudyStorage)
