import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { prepareWhisper, recognizeLocal, unloadWhisper } from '../src/ai/local-speech.ts'
import { downloads, dismissDownload, finishDownload, updateDownload } from '../src/storage/downloads.ts'

test('Only finished or failed notifications can be dismissed', () => {
  updateDownload('kokoro', '다운로드 중', 28)
  assert.equal(downloads.get('kokoro')?.title, '음성 합성 모델 (Kokoro)')
  dismissDownload('kokoro')
  assert.equal(downloads.get('kokoro')?.percent, 28)
  finishDownload('kokoro', '준비 실패')
  assert.equal(downloads.get('kokoro')?.state, 'error')
  dismissDownload('kokoro')
  assert.ok(!downloads.has('kokoro'))
})

test('Whisper keeps a shared download running after cancellation and reuses it for recognition', async (t) => {
  const requests: { size: string; samples?: Float32Array }[] = []
  let respond: (data: unknown) => void
  let terminated = false
  class FakeWorker {
    onmessage!: (event: { data: unknown }) => void
    postMessage(data: typeof requests[number]) {
      requests.push(data)
      respond = (data) => this.onmessage({ data })
    }
    terminate() {
      terminated = true
    }
  }
  const original = globalThis.Worker
  Object.assign(globalThis, { Worker: FakeWorker })
  t.after(() => Object.assign(globalThis, { Worker: original }))
  const updates: [string, number | undefined][] = []
  const run = (signal: AbortSignal) =>
    recognizeLocal('tiny', new Float32Array(8), signal, (status, percent) => updates.push([status, percent]), () => {})
  const controller = new AbortController()
  prepareWhisper('tiny')
  const first = run(controller.signal)
  await tick()
  assert.deepEqual(requests, [{ size: 'tiny' }])
  respond!({ progress: '다운로드 중', percent: 64 })
  assert.equal(updates.at(-1)?.[1], 64)
  controller.abort()
  await assert.rejects(first, { name: 'AbortError' })
  assert.equal(terminated, false)
  assert.equal(downloads.get('tiny')?.percent, 64)
  assert.throws(() => unloadWhisper('tiny'))
  respond!({ ready: true })
  await tick()
  assert.equal(downloads.get('tiny')?.state, 'complete')
  assert.equal(downloads.get('tiny')?.title, '녹음 받아쓰기 모델 (Whisper Tiny)')
  dismissDownload('tiny')
  assert.ok(!downloads.has('tiny'))
  const next = run(new AbortController().signal)
  await tick()
  assert.equal(requests.length, 2)
  assert.ok(requests[1].samples)
  respond!({ inference: { completed: 1, total: 3 } })
  assert.deepEqual(updates.at(-1), ['음성 전사 중 · 1/3 구간 완료 (33%)', 33])
  respond!({ inference: { completed: 3, total: 3 } })
  assert.deepEqual(updates.at(-1), ['전사 결과와 단어 시간을 정리하고 있습니다…', undefined])
  respond!({ text: ' hello ', words: [] })
  assert.equal(await next, 'hello')
  unloadWhisper('tiny')
  assert.ok(terminated)
})
