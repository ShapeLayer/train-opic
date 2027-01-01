import test from 'node:test'
import assert from 'node:assert/strict'
import { cachedWhisperModels, voiceCache, scanModels, removeModel } from '../src/storage/model-storage.ts'

function mockCache(entries: [string, number][]) {
  const files = new Map(entries)
  return {
    keys: async () => [...files.keys()].map((url) => new Request(url)),
    match: async ({ url }: Request) =>
      new Response(new Uint8Array(files.get(url)!), { headers: { 'content-length': '99' } }),
    delete: async ({ url }: Request) => files.delete(url),
    files,
  }
}

test('Model storage groups chunks by model and preserves other voices, apps and repositories', async () => {
  const voice = new URL('../src/voice/', import.meta.url).href
  const hf = 'https://huggingface.co/Xenova/whisper-'
  const kokoro = mockCache([
    [voice + 'kokoro-aa.bin', 5],
    [voice + 'kokoro-al.bin', 6],
    [voice + 'am_michael.bin', 3],
    [voice + 'other.bin', 2],
    [voice + 'sub/kokoro-aa.bin', 5],
  ])
  const whisper = mockCache([
    ['https://huggingface.co/onnx-community/whisper-tiny.en_timestamped/resolve/main/config.json', 4],
    [hf + 'tiny.en/resolve/main/onnx/encoder.onnx', 9],
    [hf + 'small.en/resolve/main/weights', 8],
    [hf + 'large.en/resolve/main/weights', 10],
  ])
  const stores: Record<string, ReturnType<typeof mockCache>> = {
    [voiceCache]: kokoro,
    'transformers-cache': whisper,
  }
  const storage = { keys: async () => Object.keys(stores), open: async (key: string) => stores[key] }
  const items = await scanModels(storage)
  assert.deepEqual(
    items.map((m) => [m.id, m.bytes]),
    [
      ['tiny', 13],
      ['kokoro', 11],
      ['small', 8],
      ['am_michael', 3],
    ],
  )
  await removeModel(items[0])
  await removeModel(items[1])
  assert.equal(kokoro.files.size, 3)
  assert.equal(whisper.files.size, 2)
  assert.deepEqual(
    (await scanModels(storage)).map((m) => m.id),
    ['small', 'am_michael'],
  )
})

test('Inspecting an empty browser does not create model caches', async () => {
  assert.deepEqual(
    await scanModels({
      keys: async () => ['unrelated'],
      open: async () => assert.fail('unexpected cache open'),
    }),
    [],
  )
})

test('Whisper readiness distinguishes complete downloads from partial and legacy caches', async () => {
  const root = (model: string) => `https://huggingface.co/onnx-community/whisper-${model}.en_timestamped/resolve/main/`
  const files = [
    'config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json',
    'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx',
  ]
  const partial = files.slice(0, -1)
  const cache = mockCache([
    ...files.map((file): [string, number] => [root('base') + file, 1]),
    ...partial.map((file): [string, number] => [root('tiny') + file, 1]),
    ['https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/' + files.at(-1), 1],
  ])
  const storage = { keys: async () => ['transformers-cache'], open: async () => cache }
  assert.deepEqual(await cachedWhisperModels(storage), new Set(['base']))
  cache.files.set(root('tiny') + files.at(-1), 1)
  assert.deepEqual(await cachedWhisperModels(storage), new Set(['tiny', 'base']))
})
