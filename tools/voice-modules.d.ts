// Only used when regenerating pronunciation data and bundled audio.
declare module 'kokoro-js' {
  export class KokoroTTS {
    constructor(model: null, tokenizer: (phones: string) => { input_ids: number[] })
    generate_from_ids: (ids: number[]) => number[]
    generate(text: string, options: { voice: string }): Promise<number[]>
  }
}
declare module 'onnxruntime-node' {
  export class Tensor {
    constructor(type: 'int64' | 'float32', data: BigInt64Array | Float32Array | number[], dims: number[])
  }
  export class InferenceSession {
    static create(model: Uint8Array, options: { intraOpNumThreads: number }): Promise<InferenceSession>
    run(input: Record<string, Tensor>): Promise<{ waveform: { data: Float32Array } }>
  }
}
