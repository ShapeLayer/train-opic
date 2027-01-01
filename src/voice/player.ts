import { downloads, finishDownload, updateDownload } from '../storage/downloads.ts'
import { autoDownloadLocalModels } from '../settings/settings-reset.ts'
import { routeAudio } from './audio-devices.ts'
import { clipIndex } from './clips.ts'

export const voiceOptions = {
  instant: 'Heart · 미국 여성 (빠른 재생)',
  af_heart: 'Heart · 미국 여성 (실시간 합성)',
  am_michael: 'Michael · 미국 남성 (실시간 합성)',
  system: '브라우저 내장 음성',
}
type VoiceStatus = 'idle' | 'ready' | 'error' | number
interface SpeechOptions {
  text: string
  voice: string
  speed: number
  onStart(): void
  onEnd(): void
  onError(): void
  progress(message: string): void
  onFallback?(status: VoiceStatus): void
}
interface Playback extends Pick<SpeechOptions, 'onEnd' | 'onError' | 'progress'> {
  id: number
  playing?: boolean
  player?: HTMLAudioElement
  started(): void
  stop?(): void
}
let active: Playback | null,
  worker: Worker | null,
  context: AudioContext,
  serial = 0
const recent = new Map<string, AudioBuffer>()

let status: VoiceStatus = 'idle'
export function voiceStatus() {
  return status
}
function notify(value: VoiceStatus) {
  status = value
  window.dispatchEvent(new CustomEvent('voice-status', { detail: value }))
}
export function prepareVoice(voice: string, requested = false) {
  if (!requested && !autoDownloadLocalModels()) return
  if (!['af_heart', 'am_michael'].includes(voice) || worker) return
  try {
    notify(0)
    worker = new Worker(new URL('./synthesize.js', import.meta.url), { type: 'module' })
    worker.addEventListener?.('message', ({ data }) => {
      if (data.download) {
        const { download } = data
        if (data.complete) finishDownload(download)
        else if (download === 'kokoro') updateDownload(download, '다운로드 중', Number(status))
        else updateDownload(download, '다운로드 중')
      } else if (data.error) failDownloads()
      else if (data.ready) finishDownload('kokoro')
      else if (data.progress && downloads.get('kokoro')?.state === 'active')
        updateDownload('kokoro', data.progress === 100 ? '음성 엔진 시작 중' : '다운로드 중', data.progress)
    })
    worker.onerror = () => releaseWorker()
    worker.onmessage = ({ data }) => {
      if (data.error) releaseWorker()
      else if (data.ready) {
        window.localStorage?.removeItem('opic-defer-voice')
        notify('ready')
      } else if (data.progress) notify(data.progress)
    }
    worker.postMessage({ prepare: true })
  } catch {
    releaseWorker()
  }
}
export function unloadVoice() {
  stopSpeech()
  worker?.terminate()
  worker = null
  recent.clear()
  notify('idle')
}
function failDownloads() {
  for (const id of ['kokoro', 'af_heart', 'am_michael']) finishDownload(id, '다운로드 실패 · 다시 시도하세요.')
}
function releaseWorker() {
  failDownloads()
  worker?.terminate()
  worker = null
  notify('error')
}

export function stopSpeech() {
  if (!active) return
  const job = active
  active = null
  job.stop?.()
  job.onEnd()
}

export function changeRate(speed: number) {
  if (active?.player) active.player.playbackRate = speed
}

function failed(job: Playback, error: unknown) {
  if (job !== active) return
  stopSpeech()
  console.error('Speech playback', error)
  job.onError()
}

function playClip(job: Playback, index: number, speed: number) {
  const player = new Audio()
  job.player = player
  player.src = new URL('./clips/' + index + '.mp3', import.meta.url).href
  player.playbackRate = speed
  player.preservesPitch = true
  player.onplaying = () => {
    if (active === job) job.started()
  }
  player.onended = () => {
    if (active === job) stopSpeech()
  }
  player.onerror = () => failed(job, player.error)
  job.stop = () => {
    player.onplaying = player.onended = player.onerror = null
    player.pause()
    player.removeAttribute('src')
    player.load()
  }
  routeAudio(player)
    .then(() => active === job ? player.play() : undefined)
    .catch((error) => failed(job, error))
}

function playSystem(job: Playback, text: string, speed: number, backup?: number) {
  let speech: SpeechSynthesisUtterance, timer: ReturnType<typeof setTimeout>
  function cancel() {
    clearTimeout(timer)
    if (!speech) return
    speech.onstart = speech.onend = speech.onerror = null
    speechSynthesis.cancel()
  }
  function fallback(reason: unknown) {
    if (active !== job) return
    if (backup === undefined || job.playing) return failed(job, reason)
    cancel()
    playClip(job, backup, speed)
  }
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance)
    return fallback('Browser speech unavailable')
  speech = new SpeechSynthesisUtterance(text)
  speech.lang = 'en-US'
  speech.rate = speed
  speech.onstart = () => {
    clearTimeout(timer)
    if (active === job) job.started()
  }
  speech.onend = () => {
    if (active === job) stopSpeech()
  }
  speech.onerror = (e) => fallback(e.error)
  job.stop = cancel
  timer = setTimeout(() => fallback('Browser speech timed out'), 4000)
  try {
    speechSynthesis.speak(speech)
  } catch (e) {
    fallback(e)
  }
}

function playBuffer(job: Playback, buffer: AudioBuffer) {
  if (active !== job) return
  const source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  job.stop = () => {
    source.onended = null
    source.stop()
    source.disconnect()
  }
  source.onended = () => {
    if (active === job) stopSpeech()
  }
  source.start()
  job.started()
}

async function synthesize(job: Playback, text: string, voice: string, speed: number) {
  context ??= new AudioContext()
  await context.resume()
  await routeAudio(context)
  if (active !== job) return
  const key = JSON.stringify([text, voice, speed])
  if (recent.has(key)) return playBuffer(job, recent.get(key)!)
  if (!worker) throw Error('Voice worker unavailable')
  const parts: Float32Array<ArrayBuffer>[] = []
  job.stop = () => worker?.postMessage({ cancel: job.id })
  worker.onerror = (e) => {
    releaseWorker()
    failed(job, e.message)
  }
  worker.onmessage = ({ data }) => {
    if (active !== job || data.id !== job.id) return
    try {
      if (data.error) throw Error(data.error)
      if (data.progress) job.progress(data.progress === 100 ? '합성 중' : data.progress + '%')
      if (data.samples) {
        parts.push(data.samples)
        job.progress('합성 ' + parts.length + '/' + data.count)
      }
      if (data.done) {
        // Play one continuous buffer even when synthesis runs slower than real time.
        const buffer = context.createBuffer(
          1,
          parts.reduce((n, p) => n + p.length, 0),
          24000,
        )
        let offset = 0
        for (const part of parts) {
          buffer.copyToChannel(part, 0, offset)
          offset += part.length
        }
        if (recent.size >= 8) recent.delete(recent.keys().next().value!)
        recent.set(key, buffer)
        playBuffer(job, buffer)
      }
    } catch (error) {
      failed(job, error)
    }
  }
  worker.postMessage({ id: job.id, text, voice, speed })
}

export function playSpeech({
  text,
  voice,
  speed,
  onStart,
  onEnd,
  onError,
  progress,
  onFallback,
}: SpeechOptions) {
  stopSpeech()
  const job: Playback = {
    id: ++serial,
    onEnd,
    onError,
    progress,
    started() {
      if (this.playing) return
      this.playing = true
      onStart()
    },
  }
  active = job
  try {
    progress('준비 중')
    if (voice === 'system') return playSystem(job, text, speed)
    const index = clipIndex.get(text)
    if (voice === 'instant' && index !== undefined) return playClip(job, index, speed)
    prepareVoice(voice === 'instant' ? 'af_heart' : voice, true)
    if (status !== 'ready') {
      onFallback?.(status)
      return playSystem(job, text, speed, index)
    }
    synthesize(job, text, voice === 'instant' ? 'af_heart' : voice, speed).catch((error) =>
      failed(job, error),
    )
  } catch (error) {
    failed(job, error)
  }
}
