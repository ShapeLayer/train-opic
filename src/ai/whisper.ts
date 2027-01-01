import type { Recognizer } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js'
let pipelinePromise: Promise<Recognizer> | null, current: string
const sampleRate = 16000
const chunkLength = 30
const strideLength = 5
self.onmessage = async ({
  data: { size, samples },
}: MessageEvent<{ size: string; samples?: Float32Array }>) => {
  try {
    if (current !== size || !pipelinePromise) {
      const { pipeline, env } =
        await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js')
      env.allowLocalModels = false
      env.backends.onnx.wasm.numThreads = 1
      if (pipelinePromise) await (await pipelinePromise).dispose()
      current = size
      const files = new Map<string, { loaded: number; total: number }>()
      let last = ''
      pipelinePromise = pipeline(
        'automatic-speech-recognition',
        'onnx-community/whisper-' + size + '.en_timestamped',
        {
          device: 'wasm',
          dtype: 'q8',
          progress_callback: (e) => {
            if (e.status !== 'progress' || !e.file.endsWith('.onnx')) return
            files.set(e.file, e)
            let loaded = 0, total = 0
            for (const file of files.values()) {
              loaded += file.loaded
              total += file.total
            }
            // The encoder and merged decoder can start at different times.
            const percent = files.size >= 2 && [...files.values()].every((f) => f.total > 0)
              ? Math.min(99, Math.floor(100 * loaded / total)) : undefined
            const progress = '다운로드 중 · ' + (loaded / 1048576).toFixed(1) + ' MB'
            const key = progress + percent
            if (key !== last) postMessage({ progress, percent })
            last = key
          },
        },
      )
    }
    const transcribe = await pipelinePromise
    if (!samples) return postMessage({ ready: true })
    const step = (chunkLength - 2 * strideLength) * sampleRate
    const total = 1 + Math.ceil(Math.max(0, samples.length - chunkLength * sampleRate) / step)
    let completed = 0
    const result = await transcribe(samples, {
      chunk_length_s: chunkLength,
      stride_length_s: strideLength,
      return_timestamps: 'word',
      // Transformers.js runs one generation per overlapping audio chunk.
      streamer: {
        put() {},
        end() {
          postMessage({ inference: { completed: ++completed, total } })
        },
      },
    })
    postMessage({
      text: result.text,
      words: result.chunks.map(({ text, timestamp }) => ({
        word: text.trim(),
        start: timestamp[0],
        end: timestamp[1],
      })),
    })
  } catch (e) {
    if (!samples) pipelinePromise = null
    postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
