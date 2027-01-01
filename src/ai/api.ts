import { recognizeLocal } from './local-speech.ts'
import { fetchAPI, formatError, readAPIJson, responseError } from './api-errors.ts'
import type { Entry } from '../analysis/assessment.ts'
export type Config = ReturnType<typeof preset> & { audioInput?: boolean }
type Presets = Record<string, string[]>
export type Progress = (status: string, percent?: number) => void
import { measure, readWords, type Word } from '../analysis/timing.ts'
import { instructions, reportWithLevel, coverage } from '../analysis/assessment.ts'
const timelyOrigin = 'https://hello.timelyai.io'
const timelyDirect = timelyOrigin + '/api/v2/chat/direct'
export const timelyGraders: Presets = {
  'TimelyAI · OpenAI': ['chat', timelyDirect + '/openai/v1/chat/completions', 'gpt-4o-mini'],
  'TimelyAI · OpenAI Responses': ['responses', timelyDirect + '/openai/v1/responses', 'gpt-4.1-mini'],
  'TimelyAI · Claude': ['claude', timelyDirect + '/anthropic/v1/messages', 'claude-sonnet-5', 'x-api-key'],
  'TimelyAI · Solar': ['chat', timelyDirect + '/upstage/v1/chat/completions', 'solar-pro4'],
  'TimelyAI · Gemini': [
    'gemini',
    timelyDirect + '/google/v1beta/models/{model}:generateContent',
    'gemini-3.5-flash',
    'x-goog-api-key',
  ],
}
// Presets specify the wire format, full URL, suggested model and optional auth override.
export const graders: Presets = {
  'LM Studio': ['chat', 'http://localhost:1234/v1/chat/completions', 'local-model'],
  Ollama: ['ollama', 'http://localhost:11434/api/chat', 'llama3.2'],
  'OpenAI 호환 · vLLM / llama.cpp / LiteLLM': ['chat', 'http://localhost:8000/v1/chat/completions', ''],
  'OpenAI Chat Completions': ['chat', 'https://api.openai.com/v1/chat/completions', 'gpt-4o-mini'],
  'OpenAI Responses': ['responses', 'https://api.openai.com/v1/responses', 'gpt-4.1-mini'],
  ...timelyGraders,
  'Azure OpenAI': [
    'chat',
    'https://RESOURCE.openai.azure.com/openai/v1/chat/completions',
    'deployment',
    'api-key',
  ],
  'Anthropic Claude': ['claude', 'https://api.anthropic.com/v1/messages', 'claude-sonnet-4-5', 'x-api-key'],
  'Google Gemini': [
    'gemini',
    'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent',
    'gemini-2.5-flash',
    'x-goog-api-key',
  ],
  OpenRouter: ['chat', 'https://openrouter.ai/api/v1/chat/completions', 'openai/gpt-4o-mini'],
  DeepSeek: ['chat', 'https://api.deepseek.com/chat/completions', 'deepseek-chat'],
  Mistral: ['chat', 'https://api.mistral.ai/v1/chat/completions', 'mistral-small-latest'],
  xAI: ['chat', 'https://api.x.ai/v1/chat/completions', 'grok-3-mini'],
  'Together AI': ['chat', 'https://api.together.xyz/v1/chat/completions', ''],
  'Amazon Bedrock': ['bedrock', 'https://bedrock-runtime.us-east-1.amazonaws.com/model/{model}/converse', ''],
  'Google Vertex AI': [
    'gemini',
    'https://us-central1-aiplatform.googleapis.com/v1/projects/PROJECT_ID/locations/us-central1/publishers/google/models/{model}:generateContent',
    'gemini-2.5-flash',
  ],
  Cohere: ['cohere', 'https://api.cohere.com/v2/chat', 'command-a-03-2025'],
}
export const compatibleServers: Record<string, string> = {
  'Fireworks AI': 'https://api.fireworks.ai/inference/v1',
  Cerebras: 'https://api.cerebras.ai/v1',
  Perplexity: 'https://api.perplexity.ai',
  'Hugging Face': 'https://router.huggingface.co/v1',
  'NVIDIA NIM': 'https://integrate.api.nvidia.com/v1',
  'GitHub Models': 'https://models.github.ai/inference',
  'Vercel AI Gateway': 'https://ai-gateway.vercel.sh/v1',
  'Alibaba Qwen': 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
  'Z.ai': 'https://api.z.ai/api/paas/v4',
  MiniMax: 'https://api.minimax.io/v1',
  'Moonshot AI': 'https://api.moonshot.ai/v1',
  SiliconFlow: 'https://api.siliconflow.com/v1',
  DeepInfra: 'https://api.deepinfra.com/v1/openai',
  vLLM: 'http://localhost:8000/v1',
  'llama.cpp': 'http://localhost:8080/v1',
  LiteLLM: 'http://localhost:4000/v1',
  'Open WebUI': 'http://localhost:3000/api',
}
for (const [name, base] of Object.entries(compatibleServers))
  graders[name] = ['chat', base + '/chat/completions', '']
export const transcribers: Presets = {
  '브라우저 Whisper (WASM)': ['local', '', 'base'],
  '로컬 · OpenAI 호환': ['audio', 'http://localhost:8000/v1/audio/transcriptions', 'whisper-1'],
  OpenAI: ['audio', 'https://api.openai.com/v1/audio/transcriptions', 'gpt-4o-mini-transcribe'],
  'Google Gemini': graders['Google Gemini'],
  'Google Vertex AI': graders['Google Vertex AI'],
  ElevenLabs: ['eleven', 'https://api.elevenlabs.io/v1/speech-to-text', 'scribe_v1', 'xi-api-key'],
  'Azure Speech': [
    'raw',
    'https://REGION.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US',
    '',
    'Ocp-Apim-Subscription-Key',
  ],
  'Mistral Voxtral': ['voxtral', 'https://api.mistral.ai/v1/audio/transcriptions', 'voxtral-mini-latest'],
  Deepgram: [
    'raw',
    'https://api.deepgram.com/v1/listen?model={model}&language=en&smart_format=true',
    'nova-3',
    'Token',
  ],
  'whisper.cpp': ['cpp', 'http://localhost:8080/inference', ''],
}
export function preset(group: Presets, name = Object.keys(group)[0]) {
  const [format, url, model, auth = 'Bearer'] = group[name]
  return { name, format, url, model, auth }
}
export function supportsAudioInput({ format, model, audioInput }: Pick<Config, 'format' | 'model' | 'audioInput'>) {
  if (!['gemini', 'chat', 'responses'].includes(format)) return false
  if (audioInput !== undefined) return audioInput
  if (
    /^(?:models\/|google\/)?gemini-(?:1\.5|[23](?:\.\d+)?)-(?:flash|pro)(?:-|$)/i.test(model) &&
    !/-(?:image|tts|live|native-audio)(?:-|$)/i.test(model)
  ) return true
  return format === 'chat'
    ? /^(?:openai\/)?gpt-(?:audio|4o(?:-mini)?-audio-preview)(?:[-.]|$)/i.test(model)
    : format === 'responses' && /^(?:openai\/)?gpt-6\.3-astra(?:-|$)/i.test(model)
}
export function apiURL(format: string, address: string) {
  const url = new URL(address)
  if (format === 'claude' && url.origin === timelyOrigin)
    url.pathname = url.pathname.replace(/^(\/api\/v2\/chat\/direct\/anthropic)\/(messages|models)$/, '$1/v1/$2')
  return url
}

export function requestHeaders(format: string, auth: string, key: string, endpoint: URL) {
  const headers = new Headers()
  if (key) {
    if (['Bearer', 'Token'].includes(auth)) headers.set('Authorization', auth + ' ' + key)
    else headers.set(auth, key)
  }
  if (format === 'claude') {
    headers.set('anthropic-version', '2023-06-01')
    if (endpoint.origin !== timelyOrigin) headers.set('anthropic-dangerous-direct-browser-access', 'true')
  }
  return headers
}
async function send(
  c: Config,
  key: string,
  body: Blob | FormData | Record<string, unknown>,
  signal: AbortSignal,
  receiveWords?: (words: Word[]) => void,
): Promise<string> {
  const endpoint = apiURL(c.format, c.url.replaceAll('{model}', encodeURIComponent(c.model)))
  if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password)
    throw Error('API 주소를 확인하세요.')
  if (
    c.format === 'raw' &&
    endpoint.hostname === 'api.deepgram.com' &&
    !endpoint.searchParams.has('filler_words')
  )
    endpoint.searchParams.set('filler_words', 'true')
  const headers = requestHeaders(c.format, c.auth, key, endpoint)
  if (body instanceof Blob) headers.set('Content-Type', body.type)
  else if (!(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetchAPI(endpoint, {
    method: 'POST',
    headers,
    body: body instanceof Blob || body instanceof FormData ? body : JSON.stringify(body),
    signal,
    redirect: 'error',
    credentials: 'omit',
  })
  if (!response.ok) {
    const errorBody = await response.text()
    // Some compatible servers reject optional timestamp parameters. Only retry explicit validation failures.
    if (
      (response.status === 400 || response.status === 422) &&
      body instanceof FormData &&
      body.has('timestamp_granularities[]') &&
      /timestamp_granularities|verbose_json|response_format/i.test(errorBody)
    ) {
      body.delete('timestamp_granularities[]')
      body.set('response_format', 'json')
      signal.throwIfAborted()
      return send(c, key, body, signal, receiveWords)
    }
    throw responseError(response, errorBody, key)
  }
  const { data, body: responseBody } = await readAPIJson(response, key)
  if (data?.error) throw responseError(response, responseBody, key)
  receiveWords?.(readWords(data))
  const content =
    data?.choices?.[0]?.message?.content ??
    data?.message?.content ??
    data?.content ??
    data?.candidates?.[0]?.content?.parts ??
    data?.output?.message?.content ??
    data?.output?.flatMap?.((o: { content?: unknown[] }) => o?.content || []) ??
    data?.output_text ??
    data?.text ??
    data?.DisplayText ??
    data?.results?.channels?.[0]?.alternatives?.[0]?.transcript
  const result = Array.isArray(content)
    ? content
        .filter((p) => p && !p.thought)
        .map((p) => p.text)
        .join('\n')
    : content
  if (typeof result !== 'string' || !result.trim())
    throw formatError(response, responseBody, key, '응답에서 텍스트를 찾지 못했습니다.')
  return result.trim()
}
export async function assess(
  c: Config,
  key: string,
  items: Entry[],
  signal: AbortSignal,
  {
    batch = false,
    audio = null,
    warmup = false,
    progress,
  }: { batch?: boolean; audio?: Blob | { number: number; blob: Blob }[] | null; warmup?: boolean; progress?: Progress } = {},
) {
  const recordings = audio instanceof Blob ? [{ number: items[0]?.number ?? 1, blob: audio }] : audio ?? []
  if (recordings.length && !supportsAudioInput(c))
    throw Error('선택한 모델과 API 프로토콜에서 오디오 입력을 사용할 수 없습니다.')
  const limited = warmup || (batch && coverage(items).limited)
  const system = instructions(batch, recordings.length > 0, limited, items[0]?.type)
  const prompt = JSON.stringify({ responses: items })
  const parts: Record<string, unknown>[] = []
  let totalBytes = 0
  for (const { number, blob } of recordings) {
    signal.throwIfAborted()
    progress?.(`${number}번 녹음 준비 중…`)
    const wav = wave(await decode(blob))
    totalBytes += wav.size
    if (totalBytes > 13_000_000) throw Error('녹음 첨부 용량을 초과했습니다. 첨부를 해제하거나 문항별로 채점하세요.')
    signal.throwIfAborted()
    const data = await base64(wav)
    const text = `${number}번 문항 녹음`
    if (c.format === 'gemini') {
      parts.push({ text }, { inlineData: { mimeType: 'audio/wav', data } })
    } else if (c.format === 'responses') {
      parts.push(
        { type: 'input_text', text },
        { type: 'input_audio', audio_url: `data:audio/wav;base64,${data}` },
      )
    } else {
      parts.push({ type: 'text', text }, { type: 'input_audio', input_audio: { data, format: 'wav' } })
    }
  }
  let body: Record<string, unknown> = {
    model: c.model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: parts.length ? [{ type: 'text', text: prompt }, ...parts] : prompt },
    ],
  }
  if (c.format === 'gemini') {
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ parts: [{ text: prompt }, ...parts] }],
      generationConfig: { responseMimeType: 'application/json' },
    }
  } else if (c.format === 'responses') {
    body = {
      model: c.model,
      instructions: system,
      input: parts.length ? [{ role: 'user', content: [{ type: 'input_text', text: prompt }, ...parts] }] : prompt,
    }
  } else if (c.format === 'claude')
    body = {
      model: c.model,
      system,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: batch ? 5000 : 1900,
    }
  else if (c.format === 'bedrock')
    body = {
      system: [{ text: system }],
      messages: [{ role: 'user', content: [{ text: prompt }] }],
      inferenceConfig: { maxTokens: batch ? 5000 : 1900 },
    }
  else if (c.format === 'cohere') body.stream = false
  else if (c.format === 'ollama') Object.assign(body, { stream: false, format: 'json' })
  signal.throwIfAborted()
  progress?.('AI 채점 중…')
  const result = await send(c, key, body, signal)
  signal.throwIfAborted()
  return reportWithLevel(result, items, batch, limited)
}
function base64(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}
async function decode(blob: Blob) {
  const ctx = new OfflineAudioContext(1, 1, 16000)
  const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
  const samples = new Float32Array(audio.length)
  for (let i = 0; i < audio.numberOfChannels; i++) {
    const channel = audio.getChannelData(i)
    for (let j = 0; j < samples.length; j++) samples[j] += channel[j] / audio.numberOfChannels
  }
  return samples
}
function wave(samples: Float32Array) {
  const bytes = new ArrayBuffer(44 + samples.length * 2),
    view = new DataView(bytes)
  for (const [offset, str] of [
    [0, 'RIFF'],
    [8, 'WAVEfmt '],
    [36, 'data'],
  ] as const)
    Array.from(str).forEach((s, i) => view.setUint8(offset + i, s.charCodeAt(0)))
  for (const [offset, value] of [
    [4, bytes.byteLength - 8],
    [16, 16],
    [24, 16000],
    [28, 32000],
    [40, samples.length * 2],
  ])
    view.setUint32(offset, value, true)
  for (const [offset, value] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    view.setUint16(offset, value, true)
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true))
  return new Blob([bytes], { type: 'audio/wav' })
}
export async function transcribe(
  c: Config,
  key: string,
  blob: Blob,
  signal: AbortSignal,
  progress: Progress,
  observe?: (metrics: ReturnType<typeof measure>) => void,
) {
  const samples = await decode(blob)
  signal.throwIfAborted()
  let words: Word[] = []
  // The worker takes ownership of its input buffer. Retain a copy only for local analysis.
  const text = await recognize(
    c,
    key,
    observe && c.format === 'local' ? samples.slice() : samples,
    signal,
    progress,
    (list) => (words = list),
  )
  signal.throwIfAborted()
  if (observe) observe(measure(samples, text, words))
  return text
}
// Optional second pass for old recordings and providers with no word timing.
export async function timeOriginal(blob: Blob, original: string, signal: AbortSignal, progress: Progress) {
  const samples = await decode(blob)
  let words: Word[] = []
  await recognize(
    { ...preset(transcribers), model: 'tiny' },
    '',
    samples.slice(),
    signal,
    progress,
    (list) => (words = list),
  )
  signal.throwIfAborted()
  const metrics = measure(samples, original, words)
  if (!metrics.timeline?.timed) throw Error('일치하는 단어를 찾지 못했습니다. 녹음과 원본을 확인하세요.')
  return metrics
}
async function recognize(
  c: Config,
  key: string,
  samples: Float32Array<ArrayBuffer>,
  signal: AbortSignal,
  progress: Progress,
  receiveWords: (words: Word[]) => void,
): Promise<string> {
  signal.throwIfAborted()
  if (c.format === 'local')
    return recognizeLocal(c.model, samples, signal, progress, receiveWords)
  const file = wave(samples)
  if (c.format === 'raw') return send(c, key, file, signal, receiveWords)
  if (c.format === 'gemini') {
    const data = await base64(file)
    return send(
      c,
      key,
      {
        contents: [
          {
            parts: [
              {
                text: 'Transcribe the English speech verbatim, including audible fillers, repetitions and false starts. Return only the transcript.',
              },
              { inlineData: { mimeType: 'audio/wav', data } },
            ],
          },
        ],
      },
      signal,
    )
  }
  const body = new FormData()
  body.append('file', file, 'answer.wav')
  if (c.format === 'eleven') {
    body.append('model_id', c.model)
    body.append('language_code', 'eng')
    body.append('timestamps_granularity', 'word')
    return send(c, key, body, signal, receiveWords)
  }
  if (c.model) body.append('model', c.model)
  body.append('language', 'en')
  if (c.format === 'audio' && /^whisper-(?:1|large-v3(?:-turbo)?)$/.test(c.model)) {
    body.append('response_format', 'verbose_json')
    body.append('timestamp_granularities[]', 'word')
  } else if (c.format !== 'voxtral') body.append('response_format', 'json')
  return send(c, key, body, signal, receiveWords)
}
