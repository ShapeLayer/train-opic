import { microphoneKey, speakerKey } from '../voice/audio-devices.ts'

export const localModelDownloadKey = 'opic-auto-download-local-models'

export function autoDownloadLocalModels() {
  return globalThis.localStorage?.getItem(localModelDownloadKey) !== 'off'
}

// Only preferences managed by the app reset action belong in the storage total.
export const settingKeys = [
  'opic-config', 'opic-voice', 'opic-defer-voice', 'opic-connections', localModelDownloadKey, microphoneKey, speakerKey,
] as const

export function settingsBytes(storage: Pick<Storage, 'getItem'>) {
  return settingKeys.reduce((sum, key) => {
    const value = storage.getItem(key)
    return value === null ? sum : sum + new Blob([key, value]).size
  }, 0)
}
