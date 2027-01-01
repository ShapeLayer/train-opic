import { localModels, routesFor } from '../ai/connections.ts'
import { prepareWhisper, whisperReady } from '../ai/local-speech.ts'
import { connections } from '../settings/settings.ts'
import { downloads, downloadEvents } from '../storage/downloads.ts'
import { cachedWhisperModels } from '../storage/model-storage.ts'
import { notifyError } from './notifications.ts'
import { icon } from './ui.ts'
import { t } from './locale.ts'

type Selection = NonNullable<typeof connections.state.stt>

class TranscriptionPicker extends HTMLElement {
  private lifetime?: AbortController

  connectedCallback() {
    this.lifetime?.abort()
    this.lifetime = new AbortController()
    const { signal } = this.lifetime
    const details = document.createElement('details')
    const summary = document.createElement('summary')
    const label = document.createElement('span')
    const arrow = document.createElement('span')
    arrow.className = 'transcription-picker-arrow'
    arrow.innerHTML = icon('chevron-down', 16)
    summary.append(label, arrow)
    details.append(summary)
    this.replaceChildren(details)

    const options: { selection: Selection; name: string; button: HTMLButtonElement; badge: HTMLElement; status: HTMLElement }[] = []
    let cached = new Set<string>()
    let revision = 0
    const update = () => {
      const selected = connections.state.stt
      label.textContent = t('전사 모델 선택')
      for (const option of options) {
        const { selection, name, button, badge, status } = option
        const local = selection.local
        const active = local
          ? selected?.local === local
          : !!selected && selection.id === selected.id &&
            selection.route === (selected.route ?? 'stt') &&
            selection.model === selected.model
        const ready = !!local && (cached.has(local) || whisperReady(local))
        const pending = !!local && downloads.get(local)?.state === 'active'
        const image = !local ? 'external-link' : ready ? 'check' : 'download'
        const text = !local ? '외부 연결' : ready ? '다운로드 완료' : pending ? '준비 중' : '다운로드 필요'
        if (badge.dataset.icon !== image) {
          badge.dataset.icon = image
          badge.innerHTML = icon(image, 16)
        }
        if (status.textContent !== t(text)) status.textContent = t(text)
        button.setAttribute('aria-pressed', String(active))
        if (active) label.textContent = name + ' · ' + t(text)
      }
    }
    const refresh = async () => {
      const version = ++revision
      const found = await cachedWhisperModels(window.caches).catch(() => new Set<string>())
      if (signal.aborted || version !== revision) return
      cached = found
      update()
    }
    const group = (name: string) => {
      const list = document.createElement('div')
      list.className = 'transcription-options'
      list.setAttribute('role', 'group')
      list.setAttribute('aria-label', name)
      const title = document.createElement('strong')
      title.textContent = name
      list.append(title)
      details.append(list)
      return list
    }
    const add = (list: HTMLElement, selection: Selection, name: string) => {
      const button = document.createElement('button')
      button.type = 'button'
      const badge = document.createElement('span')
      badge.className = 'transcription-option-icon'
      const title = document.createElement('span')
      title.textContent = name
      const status = document.createElement('small')
      button.append(badge, title, status)
      button.onclick = () => {
        try {
          connections.select('stt', selection)
        } catch (error) {
          notifyError('전사 모델 선택', error)
          return
        }
        if (selection.local) prepareWhisper(selection.local)
        details.open = false
        update()
        summary.focus()
      }
      list.append(button)
      options.push({ selection, name, button, badge, status })
    }
    const local = group(t('브라우저에서 전사'))
    for (const [id, name] of Object.entries(localModels))
      add(local, { local: id }, 'Whisper ' + name)
    const external = group(t('AI 연결'))
    for (const profile of connections.state.profiles) {
      const routes = routesFor(profile, 'stt')
      for (const [route, config] of routes) {
        for (const model of config.models)
          add(external, { id: profile.id, route, model: model.id },
            profile.name + ' · ' + (model.name || model.id || profile.provider) +
            (routes.length > 1 ? ' · ' + (config.path || '기본 URL') : ''))
      }
    }
    const externalNote = document.createElement('small')
    externalNote.textContent = t(external.childElementCount === 1
      ? '등록된 전사 연결이 없습니다.'
      : 'AI 연결로 전사하면 녹음이 해당 서버로 전송됩니다.')
    external.append(externalNote)
    downloadEvents.addEventListener('change', update, { signal })
    downloadEvents.addEventListener('settled', refresh, { signal })
    details.addEventListener('toggle', () => {
      if (details.open) void refresh()
    }, { signal })
    update()
    void refresh()
  }

  disconnectedCallback() {
    this.lifetime?.abort()
  }
}

customElements.define('transcription-picker', TranscriptionPicker)
