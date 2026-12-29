import type { Recognizer } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js'
let pipelinePromise: Promise<Recognizer> | null, current: string
self.onmessage = async ({
  data: { size, samples },
}: MessageEvent<{ size: string; samples: Float32Array }>) => {
  try {
    if (current !== size || !pipelinePromise) {
      const { pipeline, env } =
        await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js')
      env.allowLocalModels = false
      env.backends.onnx.wasm.numThreads = 1
      if (pipelinePromise) await (await pipelinePromise).dispose()
      current = size
      pipelinePromise = pipeline(
        'automatic-speech-recognition',
        'onnx-community/whisper-' + size + '.en_timestamped',
        {
          device: 'wasm',
          dtype: 'q8',
          progress_callback: (e) => {
            if (e.status === 'progress')
              postMessage({
                progress:
                  e.file +
                  ' ' +
                  (e.total ? Math.round(e.progress) + '%' : Math.round(e.loaded / 1048576) + ' MB'),
              })
          },
        },
      )
    }
    const transcribe = await pipelinePromise
    postMessage({ progress: '음성을 분석하고 있습니다…' })
    const result = await transcribe(samples, {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: 'word',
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
    pipelinePromise = null
    postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
