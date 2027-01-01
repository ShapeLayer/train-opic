// Minimal interfaces for the bundled WASM runtime and dynamically loaded Transformers.js.
declare module '*ort.wasm.min.mjs' {
  export const env: { wasm: { numThreads: number; wasmPaths: string } }
  export class Tensor {
    constructor(type: 'int64' | 'float32', data: BigInt64Array | Float32Array, dims: number[])
  }
  export class InferenceSession {
    static create(model: Uint8Array, options: { executionProviders: string[] }): Promise<InferenceSession>
    run(input: Record<string, Tensor>): Promise<{ waveform: { data: Float32Array } }>
  }
}
declare module 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js' {
  export const env: { allowLocalModels: boolean; backends: { onnx: { wasm: { numThreads: number } } } }
  export interface Recognizer {
    (
      samples: Float32Array,
      options: {
        chunk_length_s: number
        stride_length_s: number
        return_timestamps: 'word'
        streamer?: { put(tokens: bigint[][]): void; end(): void }
      },
    ): Promise<{ text: string; chunks: { text: string; timestamp: [number, number | null] }[] }>
    dispose(): Promise<void>
  }
  export function pipeline(
    task: 'automatic-speech-recognition',
    model: string,
    options: {
      device: 'wasm'
      dtype: 'q8'
      progress_callback: (event: {
        status: string
        file: string
        total: number
        loaded: number
        progress: number
      }) => void
    },
  ): Promise<Recognizer>
}
