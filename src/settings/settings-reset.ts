import { microphoneKey, speakerKey } from '../voice/audio-devices.ts'

// Only preferences managed by the app reset action belong in the storage total.
export const settingKeys = ['opic-config', 'opic-voice', 'opic-defer-voice', 'opic-connections', microphoneKey, speakerKey] as const

export function settingsBytes(storage: Pick<Storage, 'getItem'>) {
  return settingKeys.reduce((sum, key) => {
    const value = storage.getItem(key)
    return value === null ? sum : sum + new Blob([key, value]).size
  }, 0)
}
