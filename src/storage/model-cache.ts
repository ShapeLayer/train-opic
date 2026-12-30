import { voiceDownloading } from './downloads.ts'
import { scanModels, removeModel } from './model-storage.ts'
import { unloadVoice, voiceStatus } from '../voice/player.ts'
import { unloadWhisper } from '../ai/local-speech.ts'
import type { ModelRow } from './cache-view.ts'

export async function modelRows(): Promise<ModelRow[]> {
  const models = await scanModels(window.caches)
  return models.map((item) => ({
    id: item.id,
    title: item.title,
    color: item.color,
    bytes: item.bytes,
    voice: item.voice,
    description: `모델 캐시 · ${item.description} · 파일 ${item.files.length}개`,
    async remove() {
      if (item.voice) {
        if (typeof voiceStatus() === 'number' || voiceDownloading()) throw Error('음성 모델 준비 중')
        unloadVoice()
        if (
          item.id === 'kokoro' &&
          ['"af_heart"', '"am_michael"'].includes(localStorage.getItem('opic-voice') ?? '')
        )
          localStorage.setItem('opic-defer-voice', '1')
      } else unloadWhisper(item.id)
      await removeModel(item)
    },
  }))
}
