import { readWords, type Word } from '../analysis/timing.ts'
import { downloadEvents, downloads, finishDownload, updateDownload } from '../storage/downloads.ts'
import { autoDownloadLocalModels } from '../settings/settings-reset.ts'
import type { Progress } from './api.ts'

let worker: Worker | undefined
let loaded: string | undefined
let queue = Promise.resolve()
const pending = new Map<string, Promise<void>>()
let recognizing: string | undefined

export function whisperReady(size: string) {
  return loaded === size && !pending.size
}

export function unloadWhisper(size: string) {
  if (pending.has(size) || recognizing === size) throw Error('음성 전사 모델 사용 중')
  if (loaded === size) reset()
}

function reset() {
  worker?.terminate()
  worker = undefined
  loaded = undefined
}

// Serialize model switches and inference so only one recognizer occupies WASM memory.
function enqueue<T>(run: () => Promise<T>) {
  const result = queue.then(run)
  queue = result.then(() => {}, () => {})
  return result
}

async function load(size: string) {
  updateDownload(size, '모델 준비 중')
  try {
    const engine = (worker ??= new Worker(new URL('./whisper.js', import.meta.url), { type: 'module' }))
    await new Promise<void>((resolve, reject) => {
      engine.onerror = (e) => reject(Error(e.message || 'WASM 로드 실패'))
      engine.onmessage = ({ data }) => {
        if (data.error) reject(Error(data.error))
        else if (data.ready) resolve()
        else if (data.progress) updateDownload(size, data.progress, data.percent)
      }
      engine.postMessage({ size })
    })
    loaded = size
  } catch (error) {
    reset()
    finishDownload(size, '모델 준비 실패 · 다시 시도하세요.')
    throw error
  }
}

function prepare(size: string) {
  const existing = pending.get(size)
  if (existing) return existing
  if (whisperReady(size)) return Promise.resolve()
  updateDownload(size, '다운로드 대기 중')
  const result = enqueue(async () => {
    try {
      await load(size)
    } finally {
      pending.delete(size)
    }
    finishDownload(size)
  })
  pending.set(size, result)
  return result
}

export function prepareWhisper(size: string, requested = false) {
  if (!requested && !autoDownloadLocalModels()) return
  void prepare(size).catch(() => {}) // Failure is reported in the notification.
}

function infer(
  engine: Worker,
  size: string,
  samples: Float32Array<ArrayBuffer>,
  progress: Progress,
  receiveWords: (words: Word[]) => void,
) {
  return new Promise<string>((resolve, reject) => {
    engine.onerror = (e) => {
      reset()
      reject(Error(e.message || 'WASM 로드 실패'))
    }
    engine.onmessage = ({ data }) => {
      if (data.inference) {
        const { completed, total } = data.inference
        if (completed >= total) progress('전사 결과와 단어 시간을 정리하고 있습니다…')
        else {
          const percent = Math.floor(100 * completed / total)
          progress(`음성 전사 중 · ${completed}/${total} 구간 완료 (${percent}%)`, percent)
        }
        return
      }
      if (!data.text?.trim()) return reject(Error(data.error || '음성을 인식하지 못했습니다.'))
      receiveWords(readWords(data))
      resolve(data.text.trim())
    }
    engine.postMessage({ size, samples }, [samples.buffer])
  })
}

export async function recognizeLocal(
  size: string,
  samples: Float32Array<ArrayBuffer>,
  signal: AbortSignal,
  progress: Progress,
  receiveWords: (words: Word[]) => void,
) {
  signal.throwIfAborted()
  const report = () => {
    const item = downloads.get(size)
    if (item?.state === 'active')
      progress(item.title + ' · ' + item.status + (item.percent == null ? '' : ' · ' + item.percent + '%'), item.percent)
  }
  const ready = prepare(size)
  report()
  downloadEvents.addEventListener('change', report)
  // Abort the caller immediately while leaving the queued download intact.
  let cancel: () => void
  const aborted = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason)
    signal.addEventListener('abort', cancel, { once: true })
  })
  const task = enqueue(async () => {
    await ready
    signal.throwIfAborted()
    recognizing = size
    try {
      if (loaded !== size) {
        await load(size)
        finishDownload(size)
      }
      signal.throwIfAborted()
      progress('음성을 분석하고 있습니다…')
      const engine = worker!
      const stop = () => reset()
      signal.addEventListener('abort', stop, { once: true })
      try {
        return await Promise.race([aborted, infer(engine, size, samples, progress, receiveWords)])
      } finally {
        signal.removeEventListener('abort', stop)
        engine.onmessage = engine.onerror = null
      }
    } finally {
      recognizing = undefined
    }
  })
  try {
    return await Promise.race([task, aborted])
  } finally {
    signal.removeEventListener('abort', cancel!)
    downloadEvents.removeEventListener('change', report)
  }
}
