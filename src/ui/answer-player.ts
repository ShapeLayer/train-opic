import { esc, icon, pad } from './ui.ts'

function stamp(seconds: number) {
  return pad(Math.floor(seconds / 60)) + ':' + pad(Math.floor(seconds % 60))
}

class AnswerPlayer extends HTMLElement {
  private events?: AbortController
  private audio?: HTMLAudioElement

  connectedCallback() {
    this.innerHTML = `<audio preload="metadata" src="${esc(this.getAttribute('src'))}" hidden></audio>
      <button type="button" class="outline" aria-label="녹음 재생"></button>
      <input type="range" min="0" max="0" step="any" value="0" aria-label="녹음 재생 위치" disabled>
      <span class="answer-player-time"></span>`
    const audio = this.audio = this.querySelector('audio')!
    const play = this.querySelector('button')!
    const seek = this.querySelector('input')!
    const clock = this.querySelector('span')!
    const estimate = Number(this.dataset.seconds) || 0
    this.events = new AbortController()
    const { signal } = this.events

    const syncPosition = () => {
      const elapsed = audio.currentTime
      const total = Number.isFinite(audio.duration) ? audio.duration : Math.max(estimate, elapsed)
      seek.max = String(total)
      seek.value = String(elapsed)
      seek.disabled = !total || audio.readyState < audio.HAVE_METADATA || !!audio.error
      seek.setAttribute('aria-valuetext', stamp(elapsed) + ' / ' + stamp(total))
      clock.textContent = stamp(elapsed) + ' / ' + (total ? stamp(total) : '—')
    }
    const syncPlay = () => {
      const playing = !audio.paused && !audio.ended
      play.disabled = !!audio.error
      play.innerHTML = icon(playing ? 'pause' : 'play', 16)
      play.title = playing ? '녹음 일시정지' : '녹음 재생'
      play.setAttribute('aria-label', play.title)
    }
    const reportError = () => this.dispatchEvent(new Event('answer-playback-error', { bubbles: true }))

    for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'seeking', 'ended'])
      audio.addEventListener(event, syncPosition, { signal })
    for (const event of ['play', 'pause', 'ended'])
      audio.addEventListener(event, syncPlay, { signal })
    audio.addEventListener('error', () => {
      syncPosition()
      syncPlay()
      reportError()
    }, { signal })
    play.addEventListener('click', async () => {
      if (!audio.paused && !audio.ended) return audio.pause()
      try {
        await audio.play()
      } catch (error) {
        if (!signal.aborted && !audio.error && !(error instanceof DOMException && error.name === 'AbortError'))
          reportError()
      }
    }, { signal })
    seek.addEventListener('input', () => {
      audio.currentTime = seek.valueAsNumber
    }, { signal })
    syncPosition()
    syncPlay()
  }

  disconnectedCallback() {
    this.events?.abort()
    this.audio?.pause()
  }
}
customElements.define('answer-player', AnswerPlayer)
