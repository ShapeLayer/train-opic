export const microphoneKey = 'opic-microphone'
export const speakerKey = 'opic-speaker'

export function recordingOptions(storage: Pick<Storage, 'getItem'>): MediaStreamConstraints {
  const id = storage.getItem(microphoneKey)
  return { audio: id ? { deviceId: { exact: id } } : true }
}

type Sink = { sinkId?: string; setSinkId?: (id: string) => Promise<void> }

export async function routeAudio(target: HTMLMediaElement | AudioContext, storage: Pick<Storage, 'getItem'> = window.localStorage) {
  const sink = target as Sink
  if (!sink.setSinkId) return
  const id = storage.getItem(speakerKey) || ''
  if ((sink.sinkId ?? '') === id) return
  try {
    await sink.setSinkId(id)
  } catch {
    if (sink.sinkId) await sink.setSinkId('').catch(() => {})
    window.dispatchEvent(new Event('audio-output-error'))
  }
}
