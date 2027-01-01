import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { assess, graders, preset, type Config } from '../src/ai/api.ts'
import { APIError } from '../src/ai/api-errors.ts'
import { entry, measure } from '../src/analysis/assessment.ts'

type Clip = { path: string; start: number; end: number; sha256: string }
type Sample = {
  id: string
  videoId: string
  channel: string
  provisional?: boolean
  labelEvidence: string
  level: string
  type: string
  question: string
  transcript: string
  answerAudio: Clip
  questionAudio?: Clip
}

function pcm(root: string, clip: Clip) {
  const path = resolve(root, clip.path)
  if (!/^audio\/[\w-]+\.wav$/.test(clip.path) || realpathSync(path) !== path)
    throw Error('잘못된 파일 경로')
  const data = readFileSync(path)
  if (createHash('sha256').update(data).digest('hex') !== clip.sha256)
    throw Error('음원 해시 불일치')
  // Canonical 44-byte PCM header. Reject metadata chunks instead of treating them as samples.
  if (data.toString('ascii', 0, 4) !== 'RIFF' || data.readUInt32LE(4) !== data.length - 8 ||
      data.toString('hex', 8, 40) !== '57415645666d74201000000001000100803e0000007d00000200100064617461' ||
      data.readUInt32LE(40) !== data.length - 44 || data.length % 2 ||
      !Number.isFinite(clip.start) || !Number.isFinite(clip.end) || clip.start < 0 ||
      clip.end <= clip.start || Math.abs((data.length - 44) / 32000 - (clip.end - clip.start)) > 0.01)
    throw Error('WAV 형식 또는 구간 오류')
  const samples = new Float32Array((data.length - 44) / 2)
  for (let i = 0; i < samples.length; i++) samples[i] = data.readInt16LE(44 + 2 * i) / 32768
  return samples
}

export function loadCases(directory: string, file: 'cases.json' | 'fragments.json' = 'cases.json') {
  const root = realpathSync(directory)
  const rows: Sample[] = JSON.parse(readFileSync(resolve(root, file), 'utf8'))
  if (!Array.isArray(rows) || !rows.length) throw Error('빈 데이터셋')
  const ids = new Set<string>()
  const hashes = new Set<string>()
  return rows.map(row => {
    if (![row.channel, row.labelEvidence, row.question, row.transcript, row.id, row.videoId, row.level]
          .every(s => typeof s === 'string' && s.trim()) ||
        !/^[\w-]{11}$/.test(row.videoId) || !/^(IM[123]|IH|AL)$/.test(row.level) ||
        !['묘사','일상','경험','비교','롤플레이','의견'].includes(row.type) ||
        ids.has(row.id) || hashes.has(row.answerAudio.sha256)) throw Error('메타데이터 오류 또는 중복')
    ids.add(row.id)
    hashes.add(row.answerAudio.sha256)
    if (row.questionAudio) pcm(root, row.questionAudio)
    const metrics = measure(pcm(root, row.answerAudio), row.transcript)
    if (metrics.lowSignal) throw Error('음성 신호 부족')
    const item = entry({ en: row.question, type: row.type },
      { text: row.transcript, original: row.transcript, metrics }, 1)
    return { expected: row.level, item, provisional: row.provisional }
  })
}

class SettingsError extends Error {}

export function endpoint(mode: string, value: string) {
  if (!URL.canParse(value)) throw new SettingsError('채점 서버 전체 URL을 확인하세요.')
  const url = new URL(value)
  if (url.username || url.password || url.search || url.hash ||
      !(mode === 'api' ? url.protocol === 'https:' :
        mode === 'local' && ['http:', 'https:'].includes(url.protocol) &&
        ['127.0.0.1', '[::1]'].includes(url.hostname)))
    throw new SettingsError('api는 HTTPS, local은 루프백 주소만 허용합니다.')
  return url.href
}

const providers = {
  openai: ['OpenAI Chat Completions', 'OPENAI_API_KEY'],
  anthropic: ['Anthropic Claude', 'ANTHROPIC_API_KEY'],
  google: ['Google Gemini', 'GOOGLE_API_KEY'],
  timelyai: ['TimelyAI · OpenAI', 'TIMELYGPT_API_KEY'],
  'timelyai-responses': ['TimelyAI · OpenAI Responses', 'TIMELYGPT_API_KEY'],
  'timelyai-claude': ['TimelyAI · Claude', 'TIMELYGPT_API_KEY'],
  'timelyai-solar': ['TimelyAI · Solar', 'TIMELYGPT_API_KEY'],
  'timelyai-gemini': ['TimelyAI · Gemini', 'TIMELYGPT_API_KEY'],
  'openai-compatible': ['OpenAI 호환 · vLLM / llama.cpp / LiteLLM', 'OPENAI_COMPATIBLE_API_KEY'],
} as const

type Connection = { config: Config; key: string }

export function connection(mode: string, env: NodeJS.ProcessEnv): Connection {
  if (mode === 'local') {
    const config = preset(graders, 'LM Studio')
    const legacy = !env.RATING_PROVIDER
    config.url = endpoint(mode, env.RATING_LOCAL_URL || (legacy && env.RATING_URL) ||
      'http://127.0.0.1:1234/v1/chat/completions')
    config.model = env.RATING_LOCAL_MODEL || (legacy && env.RATING_MODEL) || config.model
    return { config, key: env.RATING_LOCAL_KEY || (legacy && env.RATING_KEY) || '' }
  }
  const provider = env.RATING_PROVIDER || 'openai-compatible'
  if (mode !== 'api' || !Object.hasOwn(providers, provider)) throw new SettingsError('실행 모드와 RATING_PROVIDER 설정을 확인하세요.')
  const [name, keyName] = providers[provider as keyof typeof providers]
  const config = preset(graders, name)
  config.model = env.RATING_MODEL?.trim() || config.model
  if (!config.model) throw new SettingsError('RATING_MODEL을 지정하세요.')
  const key = env[keyName]?.trim() || (provider === 'openai-compatible' && env.RATING_KEY) || ''
  if (provider === 'openai-compatible') {
    config.url = endpoint(mode, env.RATING_URL || '')
  } else if (!key) throw new SettingsError(keyName + ' 설정이 필요합니다.')
  return { config, key }
}

async function grade({ config, key }: Connection, item: ReturnType<typeof entry>) {
  const signal = AbortSignal.timeout(180_000)
  let result: Awaited<ReturnType<typeof assess>>
  for (let attempt = 0; ; attempt++) {
    try {
      result = await assess(config, key, [item], signal)
      break
    } catch (error) {
      // Retry only explicit temporary service errors, never invalid grades or timeouts.
      if (attempt >= 2 || !(error instanceof APIError) || error.status !== 503) throw error
      await sleep(2000 * 2 ** attempt, undefined, { signal })
    }
  }
  const actual = result.level
  if (!actual) throw Error('응답 형식 오류')
  return actual
}

export async function probe(client: Connection) {
  const item = entry({ en: 'Describe your favorite room.', type: '묘사' },
    { text: 'I like my kitchen. The big windows let in lots of light.' }, 1)
  await grade(client, item)
  return { connected: true, provider: client.config.name }
}

export async function evaluate(rows: ReturnType<typeof loadCases>, client: Connection) {
  let exact = 0
  const confusion: Record<string, Record<string, number>> = {}
  for (const { expected, item } of rows) {
    const actual = await grade(client, item)
    if (actual === expected) exact++
    const counts = confusion[expected] ??= {}
    counts[actual] = (counts[actual] ?? 0) + 1
  }
  return { total: rows.length, exact, accuracy: exact / rows.length, confusion }
}

async function main() {
  const env = process.env
  const mode = process.argv[2] ?? 'check'
  if (!env.CI && existsSync('.env')) process.loadEnvFile('.env')
  if (mode === 'probe') {
    console.log(JSON.stringify(await probe(connection(process.argv[3] ?? 'api', env))))
    return
  }
  const directory = env.RATING_DIR || '../train-opic-rating-test'
  const rows = loadCases(directory)
  if (mode === 'check') {
    const fragments = existsSync(resolve(directory, 'fragments.json'))
      ? loadCases(directory, 'fragments.json').length : 0
    console.log(JSON.stringify({ validated: rows.length, fragments }))
    return
  }
  const client = connection(mode, env)
  const minimum = Number(env.RATING_MIN_ACCURACY ?? 0)
  if (!(minimum >= 0 && minimum <= 1)) throw Error('설정 오류')
  const selected = rows.filter(row => !row.provisional || env.RATING_INCLUDE_PROVISIONAL === 'true')
  if (!selected.length) throw Error('평가 대상 없음')
  const summary = await evaluate(selected, client)
  console.log(JSON.stringify(summary))
  if (summary.accuracy < minimum) process.exitCode = 1
}

if (import.meta.main) main().catch((error: unknown) => {
  const status = error instanceof APIError && error.status
  if (error instanceof SettingsError) console.error(error.message)
  else if (status) console.error('AI 요청 실패 · HTTP ' + status)
  else if (process.argv[2] === 'probe') console.error('AI 연결 실패. 서버 주소와 모델, 응답 형식을 확인하세요.')
  else console.error('평가 실패. 데이터 경로와 WAV, 모델 설정, 서버 응답 형식을 확인하세요.')
  process.exitCode = 1
})
