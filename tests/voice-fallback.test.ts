import test from 'node:test'
import assert from 'node:assert/strict'
import { playSpeech, prepareVoice, stopSpeech, voiceStatus } from '../src/voice/player.ts'
import { bank } from '../src/questions/questions.ts'

test('Preparing Kokoro does not interrupt temporary browser speech, or consume a second play', async (t) => {
  interface MockWorker {
    messages: { voice?: string }[]
    onmessage: (event: { data: { ready: boolean } }) => void
  }
  const workers: MockWorker[] = [],
    spoken: string[] = []
  let plays = 0,
    ends = 0,
    notices = 0
  function mock(name: string, value: unknown) {
    const old = (globalThis as Record<string, unknown>)[name]
    ;(globalThis as Record<string, unknown>)[name] = value
    t.after(() => {
      if (old === undefined) delete (globalThis as Record<string, unknown>)[name]
      else (globalThis as Record<string, unknown>)[name] = old
    })
  }
  mock('window', { speechSynthesis: {}, SpeechSynthesisUtterance: class {}, dispatchEvent() {} })
  mock('dispatchEvent', () => {})
  mock(
    'SpeechSynthesisUtterance',
    class {
      text: string
      constructor(text: string) {
        this.text = text
      }
    },
  )
  mock('speechSynthesis', {
    speak(s: { text: string; onstart(): void }) {
      spoken.push(s.text)
      s.onstart()
    },
    cancel() {},
  })
  mock(
    'Worker',
    class {
      constructor() {
        workers.push(this)
      }
      onmessage!: MockWorker['onmessage']
      messages: { voice?: string }[] = []
      postMessage(data: { voice?: string }) {
        this.messages.push(data)
      }
    },
  )
  mock(
    'AudioContext',
    class {
      async resume() {}
    },
  )
  const request = {
    voice: 'am_michael',
    text: bank[0].en,
    speed: 1,
    progress() {},
    onStart() {
      plays++
    },
    onEnd() {
      ends++
    },
    onFallback() {
      notices++
    },
    onError() {
      assert.fail('unexpected failure')
    },
  }
  prepareVoice(request.voice)
  playSpeech(request)
  assert.equal(notices, 1)
  assert.equal(plays, 1)
  assert.deepEqual(spoken, [request.text])
  const worker = workers[0]
  worker.onmessage({ data: { ready: true } })
  assert.equal(voiceStatus(), 'ready')
  assert.equal(ends, 0)
  assert.equal(plays, 1)
  stopSpeech()
  playSpeech(request)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(workers.length, 1)
  assert.equal(worker.messages.at(-1)?.voice, 'am_michael')
  assert.equal(notices, 1)
  stopSpeech()
  playSpeech({ ...request, voice: 'system' })
  assert.equal(plays, 2)
  assert.equal(notices, 1)
  stopSpeech()
})
