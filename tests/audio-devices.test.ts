import test from 'node:test'
import assert from 'node:assert/strict'
import { recordingOptions, routeAudio } from '../src/voice/audio-devices.ts'

const devices = new Map([['opic-microphone', 'usb'], ['opic-speaker', 'headset']])
const selected = { getItem: (key: string) => devices.get(key) ?? null }
const defaults = { getItem: () => null }

test('Recording uses the system default or requires the selected microphone', () => {
  assert.deepEqual(recordingOptions(defaults), { audio: true })
  assert.deepEqual(recordingOptions(selected), { audio: { deviceId: { exact: 'usb' } } })
})

test('Playback switches to the selected output and back to default on a reused player', async () => {
  const calls: string[] = []
  const player = {
    sinkId: '',
    async setSinkId(id: string) {
      calls.push(id)
      this.sinkId = id
    },
  }
  const audio = player as HTMLMediaElement
  await routeAudio(audio, defaults)
  await routeAudio(audio, selected)
  await routeAudio(audio, selected)
  await routeAudio(audio, defaults)
  assert.deepEqual(calls, ['headset', ''])
  await routeAudio({} as AudioContext, selected)
})
