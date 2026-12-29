// Optional build step for future question-bank changes. Keep old IDs stable.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { InferenceSession, Tensor } from 'onnxruntime-node'
import { clipIndex } from '../src/voice/clips.ts'

const asset = (name: string) => new URL('../public/voice/' + name, import.meta.url)
const tokens: Record<string, number[][]> = JSON.parse(await readFile(asset('tokens.json'), 'utf8'))
const chunks = await Promise.all(
  [...'abcdefghijkl'].map((letter) => readFile(asset('kokoro-a' + letter + '.bin'))),
)
const model = await InferenceSession.create(Buffer.concat(chunks), { intraOpNumThreads: 2 })
const styles = new Float32Array((await readFile(asset('af_heart.bin'))).buffer)
await mkdir(asset('clips/'), { recursive: true })
let next = Math.max(-1, ...clipIndex.values()) + 1
for (const [text, parts] of Object.entries(tokens)) {
  const id = clipIndex.get(text) ?? next++
  const file = fileURLToPath(asset('clips/' + id + '.mp3'))
  if (
    clipIndex.has(text) &&
    (await access(file).then(
      () => true,
      () => false,
    )) &&
    !process.argv.includes('--all')
  )
    continue
  const audio = []
  for (const ids of parts) {
    const pos = (ids.length - 2) * 256
    const { waveform } = await model.run({
      input_ids: new Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
      style: new Tensor('float32', styles.slice(pos, pos + 256), [1, 256]),
      speed: new Tensor('float32', [1], [1]),
    })
    audio.push(Buffer.from(waveform.data.buffer, waveform.data.byteOffset, waveform.data.byteLength))
  }
  const output = spawnSync(
    'ffmpeg',
    [
      '-nostdin',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'f32le',
      '-ar',
      '24000',
      '-ac',
      '1',
      '-i',
      'pipe:0',
      '-b:a',
      '56k',
      file,
    ],
    { input: Buffer.concat(audio) },
  )
  if (output.error) throw output.error
  if (output.status !== 0) throw Error(output.stderr.toString())
  clipIndex.set(text, id)
  console.log(file)
}
await writeFile(new URL('../src/voice/clips.ts', import.meta.url), 'export const clipIndex=new Map(' + JSON.stringify([...clipIndex]) + ')\n')
