import { microphoneKey, speakerKey } from '../voice/audio-devices.ts'

class AudioSettings extends HTMLElement {
  private revision = 0
  private refresh = async () => {
    const revision = ++this.revision
    try {
      const devices = await navigator.mediaDevices.enumerateDevices()
      if (revision !== this.revision) return
      for (const field of this.querySelectorAll('select')) {
        const input = field.name === microphoneKey
        const kind = input ? 'audioinput' : 'audiooutput'
        const saved = localStorage.getItem(field.name) || ''
        field.replaceChildren(new Option('시스템 기본 장치', ''))
        for (const device of devices) {
          if (device.kind !== kind || !device.deviceId || device.deviceId === 'default') continue
          const label = device.label || (input ? '마이크 ' : '스피커 ') + field.length
          field.add(new Option(label, device.deviceId))
        }
        field.value = saved
        if (field.selectedIndex < 0) {
          field.add(new Option('저장한 장치를 찾을 수 없음', saved, false, true))
        }
      }
    } catch {
      if (revision === this.revision) this.message('장치 목록을 불러올 수 없습니다. 브라우저 권한을 확인하세요.')
    }
  }

  private message(text: string) {
    this.querySelector('[role=status]')!.textContent = text
  }

  connectedCallback() {
    const media = navigator.mediaDevices as (MediaDevices & {
      selectAudioOutput?: () => Promise<MediaDeviceInfo>
    }) | undefined
    const output = typeof HTMLMediaElement.prototype.setSinkId === 'function'
    const synthesis = window.AudioContext && 'setSinkId' in AudioContext.prototype
    this.innerHTML = `<p>선택한 장치는 이 브라우저에 저장됩니다.</p>
      <h3><label for="micDevice">마이크</label></h3>
      <select id="micDevice" name="${microphoneKey}"><option value="">시스템 기본 장치</option></select>
      <small>다음 녹음부터 적용됩니다.</small>
      <h3><label for="speakerDevice">스피커 또는 헤드폰</label></h3>
      <select id="speakerDevice" name="${speakerKey}" ${output ? '' : 'disabled'}><option value="">시스템 기본 장치</option></select>
      <small>${output ? '질문과 녹음 재생에 사용합니다. 브라우저 내장 음성' + (synthesis ? '은' : '과 직접 합성 음성은') + ' 시스템 기본 장치로 재생됩니다.' : '이 브라우저에서는 시스템 설정에서 출력 장치를 변경하세요.'}</small>
      <p>장치가 보이지 않으면 목록을 새로고침하고 마이크 접근을 허용하세요.</p>
      <div class="device-actions">
        <button type="button" class="outline">장치 목록 새로고침</button>
        ${output && media?.selectAudioOutput ? '<button type="button" class="outline">출력 장치 추가</button>' : ''}
      </div>
      <p role="status"></p>`
    const [permission, choose] = this.querySelectorAll('button')
    if (!media?.enumerateDevices) {
      this.querySelectorAll('select,button').forEach((el) => el.setAttribute('disabled', ''))
      this.message('장치 선택에는 HTTPS 또는 localhost와 지원 브라우저가 필요합니다.')
      return
    }
    const save = (key: string, id: string) => {
      if (id) localStorage.setItem(key, id)
      else localStorage.removeItem(key)
      this.message('오디오 장치 설정을 저장했습니다.')
    }
    for (const field of this.querySelectorAll('select'))
      field.onchange = () => save(field.name, field.value)
    permission.onclick = async () => {
      permission.disabled = true
      try {
        const stream = await media.getUserMedia({ audio: true })
        try {
          this.message('')
          if (this.isConnected) await this.refresh()
        } finally {
          stream.getTracks().forEach((track) => track.stop())
        }
      } catch {
        this.message('마이크 연결과 브라우저의 마이크 권한을 확인하세요.')
      } finally {
        permission.disabled = false
      }
    }
    if (choose) choose.onclick = async () => {
      try {
        const device = await media.selectAudioOutput!()
        if (!this.isConnected) return
        save(speakerKey, device.deviceId)
        await this.refresh()
      } catch {
        this.message('출력 장치를 추가하지 않았습니다.')
      }
    }
    media.addEventListener('devicechange', this.refresh)
    void this.refresh()
  }

  disconnectedCallback() {
    this.revision++
    navigator.mediaDevices?.removeEventListener('devicechange', this.refresh)
  }
}

customElements.define('audio-settings', AudioSettings)
