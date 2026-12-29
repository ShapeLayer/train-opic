import { nearby, type Timeline, type Span } from './timing.ts'

const stamp = (s: number) => Math.floor(s / 60) + ':' + (s % 60).toFixed(2).padStart(5, '0')
const interval = (span: Span) => stamp(span.start) + ' – ' + stamp(span.end)
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export class SpeechReview extends HTMLElement {
  private controller?: AbortController
  private frame = 0
  private audio?: HTMLAudioElement
  private showError?: (message: string) => void
  disconnectedCallback() {
    this.controller?.abort()
    cancelAnimationFrame(this.frame)
  }
  playFrom(start: number) {
    const audio = this.audio
    if (!audio || !this.isConnected) return
    audio.currentTime = start
    audio.play().catch((e) => {
      if (e.name !== 'AbortError') this.showError?.('녹음을 재생할 수 없습니다. 파일을 확인하세요.')
    })
  }
  attach(t: Timeline, audio: HTMLAudioElement, notice: (message: string) => void) {
    this.disconnectedCallback()
    this.controller = new AbortController()
    const { signal } = this.controller
    this.audio = audio
    this.showError = notice
    this.innerHTML = `<div class="sync-header"><strong>전사 원본 듣기</strong><button type="button" class="outline">재생</button><output aria-live="off">0:00.00</output></div>
    <div class="legend"><span class="sound-tag">음성 필러 후보</span><span class="phrase-tag">담화 표현 후보</span><span class="repeated">반복</span><span class="gap-tag">쉼</span></div>
    <div lang="en" class="ribbon" aria-label="단어별 전사 원본"></div>
    <small class="cue"></small><div class="pace"></div>`
    const play = this.querySelector('button')!
    const clock = this.querySelector('output')!
    const ribbon = this.querySelector<HTMLElement>('.ribbon')!
    const cue = this.querySelector<HTMLElement>('.cue')!
    const pace = this.querySelector<HTMLElement>('.pace')!
    const spans: { span: Span; el: HTMLElement }[] = []
    function chip(label: string, span: Span | undefined, classes: string, parent: HTMLElement) {
      const el = document.createElement(span ? 'button' : 'span')
      el.textContent = label
      el.className = classes
      if (span) {
        el.title = interval(span)
        el.setAttribute('aria-label', label + ' · ' + el.title)
        el.dataset.seek = String(span.start)
        spans.push({ span, el })
      }
      parent.append(el, document.createTextNode(' '))
      return el
    }
    const pauses = new Map<number, Span[]>()
    for (const pause of t.pauses) {
      const index = nearby(t, pause)
      pauses.set(index, [...(pauses.get(index) ?? []), pause])
    }
    for (let i = 0; i <= t.tokens.length; i++) {
      for (const pause of pauses.get(i) ?? [])
        chip('쉼 ' + (pause.end - pause.start).toFixed(2) + '초', pause, 'gap-tag', ribbon)
      const token = t.tokens[i]
      if (!token) continue
      const classes = [
        'spoken',
        token.filler ? token.filler + '-tag' : '',
        token.repeat ? 'repeated' : '',
      ].join(' ')
      chip(token.word, token.timing, classes, ribbon)
    }
    if (!t.timed) ribbon.remove()
    cue.textContent = t.timed
      ? '단어와 쉼을 눌러 다시 들으세요. 시간은 추정값이며 색상은 평가 점수를 뜻하지 않습니다.'
      : '단어 시간이 없습니다. 쉼은 원본 녹음으로 분석했습니다.'
    if (!t.timed && t.pauses.length) {
      const gaps = document.createElement('div')
      for (const pause of t.pauses)
        chip(stamp(pause.start) + ' · ' + (pause.end - pause.start).toFixed(2) + '초', pause, 'gap-tag', gaps)
      pace.append(gaps)
    }
    if (t.windows.length > 1) {
      const caption = document.createElement('small')
      caption.textContent = '구간별 속도 · 단어/분'
      const chart = document.createElement('div')
      chart.className = 'pace-bars'
      const max = Math.max(1, ...t.windows.map((w) => w.wpm))
      for (const w of t.windows) {
        const bar = chip(String(w.wpm), w, 'pace-bar', chart)
        bar.style.setProperty('--bar', Math.round((w.wpm / max) * 100) + '%')
        const label = document.createElement('small')
        label.textContent = stamp(w.start).split('.')[0]
        bar.append(label)
      }
      pace.append(caption, chart)
    }
    // Search sorted spans so long responses don't require a full scan on each frame.
    const group = (selector: string) =>
      spans.filter((x) => x.el.matches(selector)).sort((a, b) => a.span.start - b.span.start)
    const words = group('.spoken'),
      gaps = group('.gap-tag'),
      bars = group('.pace-bar')
    const at = (set: typeof spans, time: number) => {
      let lo = 0,
        hi = set.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (set[mid].span.start <= time) lo = mid + 1
        else hi = mid
      }
      return lo && time < set[lo - 1].span.end ? set[lo - 1].el : undefined
    }
    let active: HTMLElement | undefined, bar: HTMLElement | undefined
    function sync() {
      const time = audio.currentTime
      const label = audio.paused ? '재생' : '일시 정지'
      if (clock.textContent !== stamp(time)) clock.textContent = stamp(time)
      if (play.textContent !== label) play.textContent = label
      const current = audio.ended ? undefined : (at(gaps, time) ?? at(words, time))
      if (current !== active) {
        active?.removeAttribute('aria-current')
        active = current
        active?.setAttribute('aria-current', 'true')
        if (active && ribbon.contains(active)) {
          const top = active.offsetTop
          if (top < ribbon.scrollTop || top + active.offsetHeight > ribbon.scrollTop + ribbon.clientHeight)
            ribbon.scrollTop = Math.max(0, top - ribbon.clientHeight / 2)
        }
      }
      const currentBar = at(bars, time)
      if (currentBar !== bar) {
        bar?.removeAttribute('aria-current')
        bar = currentBar
        bar?.setAttribute('aria-current', 'true')
      }
    }
    const animate = () => {
      cancelAnimationFrame(this.frame)
      sync()
      if (!audio.paused && !audio.ended) this.frame = requestAnimationFrame(animate)
    }
    for (const name of ['play', 'pause', 'ended', 'seeking', 'seeked', 'timeupdate'])
      audio.addEventListener(name, animate, { signal })
    this.addEventListener(
      'click',
      (e) => {
        const button = (e.target as Element).closest('button')
        if (button === play) {
          if (audio.paused) audio.play().catch(() => notice('녹음을 재생할 수 없습니다.'))
          else audio.pause()
        } else if (button?.dataset.seek) this.playFrom(Number(button.dataset.seek))
      },
      { signal },
    )
    animate()
  }
}
customElements.define('speech-review', SpeechReview)

// Match only an unambiguous contiguous quote, never jump to an arbitrary repeated phrase.
export function quoteStart(t: Timeline, quote: string) {
  const parts = normalize(quote).split(' ')
  if (!parts[0]) return
  const words = t.tokens.flatMap((w) =>
    normalize(w.word)
      .split(' ')
      .filter(Boolean)
      .map((key) => ({ key, start: w.timing?.start })),
  )
  const hits = words.filter((w, i) => w.key === parts[0] && parts.every((p, j) => words[i + j]?.key === p))
  return hits.length === 1 ? hits[0].start : undefined
}
