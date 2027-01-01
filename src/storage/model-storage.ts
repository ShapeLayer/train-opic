interface ModelFiles {
  keys(): Promise<readonly Request[]>
  match(request: Request): Promise<Response | undefined>
  delete(request: Request): Promise<boolean>
}
interface ModelStorage {
  keys(): Promise<string[]>
  open(name: string): Promise<ModelFiles>
}
export interface CacheItem {
  id: string
  title: string
  description: string
  color: string
  cache: ModelFiles
  files: Request[]
  bytes: number
  voice: boolean
}
export const voiceCache = 'opic-kokoro-1939ad2a'
const voiceRoot = new URL('../voice/', import.meta.url).href
const whisperCache = 'transformers-cache'
const models: Record<string, string[]> = {
  kokoro: ['음성 합성 모델 (Kokoro)', '음성 읽기 · 공통 모델', '#fa743c'],
  af_heart: ['여성 음성 모델 (Kokoro Heart)', 'Kokoro · 여성 음성', '#a16ada'],
  am_michael: ['남성 음성 모델 (Kokoro Michael)', 'Kokoro · 남성 음성', '#df517d'],
  tiny: ['녹음 받아쓰기 모델 (Whisper Tiny)', '음성 전사', '#19b592'],
  base: ['녹음 받아쓰기 모델 (Whisper Base)', '음성 전사', '#4285ee'],
  small: ['녹음 받아쓰기 모델 (Whisper Small)', '음성 전사', '#e6af22'],
}

export function modelTitle(id: string) {
  return models[id]?.[0] ?? id
}

function identify(cache: string, url: string) {
  if (cache === whisperCache) {
    const match =
      /^https:\/\/huggingface\.co\/(Xenova|onnx-community)\/whisper-(tiny|base|small)\.en(_timestamped)?\/resolve\/main\/.+/.exec(
        url,
      )
    if (match && (match[1] === 'onnx-community') === Boolean(match[3])) return match[2]
    return
  }
  if (!url.startsWith(voiceRoot)) return
  const name = url.slice(voiceRoot.length)
  if (/^kokoro-a[a-l]\.bin$/.test(name)) return 'kokoro'
  return /^(af_heart|am_michael)\.bin$/.exec(name)?.[1]
}

export async function scanModels(storage: ModelStorage) {
  const groups = new Map<string, CacheItem>()
  const names = await storage.keys()
  for (const name of [voiceCache, whisperCache]) {
    if (!names.includes(name)) continue
    const cache = await storage.open(name)
    for (const request of await cache.keys()) {
      const id = identify(name, request.url)
      if (!id) continue
      const response = await cache.match(request)
      if (!response) continue
      const [title, description, color] = models[id]
      const item: CacheItem = groups.get(id) ?? {
        id,
        title,
        description,
        color,
        cache,
        files: [],
        bytes: 0,
        voice: name === voiceCache,
      }
      item.bytes += (await response.blob()).size
      item.files.push(request)
      groups.set(id, item)
    }
  }
  return [...groups.values()].sort((a, b) => b.bytes - a.bytes)
}

export async function cachedWhisperModels(storage: ModelStorage) {
  const cached = new Set<string>()
  if (!(await storage.keys()).includes(whisperCache)) return cached
  const cache = await storage.open(whisperCache)
  const urls = new Set((await cache.keys()).map(({ url }) => url))
  const files = [
    'config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json',
    'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx',
  ]
  for (const model of ['tiny', 'base', 'small']) {
    const root = `https://huggingface.co/onnx-community/whisper-${model}.en_timestamped/resolve/main/`
    if (files.every((file) => urls.has(root + file))) cached.add(model)
  }
  return cached
}

export async function removeModel(item: CacheItem) {
  for (const file of item.files) await item.cache.delete(file)
}
