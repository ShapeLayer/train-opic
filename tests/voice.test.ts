import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { bank } from '../src/questions/questions.ts'
import { clipIndex } from '../src/voice/clips.ts'
import { voiceOptions } from '../src/voice/player.ts'

const file = (name: string) => new URL('../public/voice/' + name, import.meta.url)
const texts = [...new Set(bank.flatMap((q) => [q.en, q.sample]))]

test('Every English prompt and example has pronunciation data and a distinct playable asset', async () => {
  const pronunciation = JSON.parse(await readFile(file('tokens.json'), 'utf8'))
  const ids = new Set()
  for (const text of texts) {
    const parts = pronunciation[text]
    assert.ok(parts?.length, text)
    for (const part of parts) {
      assert.ok(part.length > 2 && part.length <= 511)
      assert.equal(part[0], 0)
      assert.equal(part.at(-1), 0)
    }
    const id = clipIndex.get(text)
    assert.ok(Number.isInteger(id) && !ids.has(id), text)
    ids.add(id)
    const mp3 = await readFile(file('clips/' + id + '.mp3'))
    assert.ok(mp3.length > 1000 && mp3.toString('ascii', 0, 3) === 'ID3', text)
  }
})
test('TTS has complete local model, styles and runtime', async () => {
  let total = 0
  for (const part of 'abcdefghijkl') total += (await stat(file('kokoro-a' + part + '.bin'))).size
  assert.equal(total, 92361116)
  for (const key of ['af_heart', 'am_michael'] as const) {
    assert.ok(voiceOptions[key])
    assert.equal((await stat(file(key + '.bin'))).size, 510 * 1024)
  }
  const wasm = await readFile(file('ort-wasm-simd-threaded.wasm'))
  assert.ok(WebAssembly.validate(wasm))
})
