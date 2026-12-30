import { voiceCache as cacheName } from '../storage/model-storage.ts'
import { env, InferenceSession, Tensor } from './ort.wasm.min.mjs'

env.wasm.numThreads = 1
env.wasm.wasmPaths = new URL('./', import.meta.url).href
let session: InferenceSession, tokens: Record<string, number[][]>
const voices = new Map<string, Float32Array>()
async function openCache() {
  try {
    return await self.caches.open(cacheName)
  } catch {
    return null
  }
}
const cache = openCache()

async function load(name: string, size: number) {
  const url = new URL(name, import.meta.url)
  const storage = await cache
  const saved = await storage?.match(url).catch(() => null)
  if (saved) {
    const bytes = await saved.arrayBuffer()
    if (bytes.byteLength === size) return bytes
  }
  const download = name.startsWith('kokoro-') ? 'kokoro' : name.split('.')[0]
  postMessage({ download })
  const res = await fetch(url)
  if (!res.ok) throw Error(name)
  const bytes = await res.arrayBuffer()
  if (bytes.byteLength !== size) throw Error(name)
  await storage?.put(url, new Response(bytes)).catch(() => {})
  if (download !== 'kokoro') postMessage({ download, complete: true })
  return bytes
}

async function init(id?: number) {
  const model = new Uint8Array(92361116)
  const chunk = 8 * 1024 * 1024
  for (let i = 0; i * chunk < model.length; i++) {
    const name = 'kokoro-a' + String.fromCharCode(97 + i) + '.bin'
    const end = Math.min((i + 1) * chunk, model.length)
    model.set(new Uint8Array(await load(name, end - i * chunk)), i * chunk)
    postMessage({ id, progress: Math.floor((end / model.length) * 100) })
  }
  return InferenceSession.create(model, { executionProviders: ['wasm'] })
}

type SynthesisRequest = { id: number; text: string; voice: string; speed: number }
async function synthesize({ id, text, voice, speed }: SynthesisRequest) {
  tokens ??= await (await fetch(new URL('./tokens.json', import.meta.url))).json()
  const sentences = tokens[text]
  if (!Array.isArray(sentences)) throw Error('Missing pronunciation data')
  if (!session) throw Error('Engine not prepared')
  if (!voices.has(voice)) voices.set(voice, new Float32Array(await load(voice + '.bin', 510 * 1024)))
  const styles = voices.get(voice)!
  for (const ids of sentences) {
    if (id !== latest) return
    const start = (ids.length - 2) * 256
    const { waveform } = await session.run({
      input_ids: new Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      style: new Tensor('float32', styles.slice(start, start + 256), [1, 256]),
      speed: new Tensor('float32', Float32Array.of(speed), [1]),
    })
    const samples = waveform.data.slice()
    if (!samples.length || !samples.every(Number.isFinite)) throw Error('Invalid waveform')
    postMessage({ id, samples, count: sentences.length }, { transfer: [samples.buffer] })
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  postMessage({ id, done: true })
}

// Keep the model download independent of individual playback requests.
let latest: number | null,
  queue = Promise.resolve()
type WorkerRequest = SynthesisRequest | { prepare: true } | { cancel: number }
self.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  if ('cancel' in data) {
    if (latest === data.cancel) latest = null
    return
  }
  const id = 'id' in data ? data.id : undefined
  latest = id ?? null
  queue = queue
    .then(async () => {
      if ('prepare' in data) {
        session = await init()
        postMessage({ ready: true })
      } else if (data.id === latest) await synthesize(data)
    })
    .catch((e) => postMessage({ id, error: e.message }))
}
