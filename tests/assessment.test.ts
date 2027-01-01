import test from 'node:test'
import assert from 'node:assert/strict'
import { entry, coverage, report, reportWithLevel, measure } from '../src/analysis/assessment.ts'
import { apiURL, assess, preset, graders, supportsAudioInput } from '../src/ai/api.ts'
import { APIError } from '../src/ai/api-errors.ts'

const text = 'I used to live near a park.'
const items = ['묘사', '경험', '롤플레이'].map((type, i) =>
  entry({ en: 'Sample', type }, { original: text, text: 'edited' }, i + 1, true),
)
const output = {
  level: 'IH',
  function: 'a',
  accuracy: 'b',
  context: 'c',
  textType: 'd',
  boundary: 'e',
  summary: 'f',
  evidence: [
    { number: 1, quote: 'I used to' },
    { number: 2, quote: 'live near a park' },
  ],
}

test('Exam entries use the original and never substitute an edit or an older typed answer', () => {
  assert.equal(items[0].answer, text)
  assert.equal(entry({ en: 'Sample', type: '일상' }, { text: 'edited' }, 1, true).answer, '')
  const edit = entry(
    { en: 'Sample', type: '일상' },
    { text: 'edited', original: text, metrics: { seconds: 20, lowSignal: true } },
    1,
  )
  assert.equal(edit.source, '수정본')
  assert.equal(edit.observations, undefined)
  assert.equal(coverage(items).limited, false)
  assert.ok(coverage(items.slice(0, 2)).limited)
  assert.ok(coverage([items[0], items[0], items[0]]).limited)
})
test('Reports withhold grades for missing evidence, made-up quotes and missing factors', () => {
  const check = (values: Partial<typeof output>, limited = false) =>
    report(JSON.stringify({ ...output, ...values }), items, true, limited)
  assert.match(check({}), /등급 · IH/)
  assert.match(check({}, true), /등급 · 보류/)
  assert.match(check({ accuracy: '' }), /등급 · 보류/)
  assert.match(check({ evidence: [output.evidence[0], output.evidence[0]] }), /등급 · 보류/)
  const wrong = check({ evidence: [output.evidence[0], { number: 2, quote: 'fabricated' }] })
  assert.match(wrong, /등급 · 보류/)
  assert.doesNotMatch(wrong, /fabricated/)
  assert.match(report('invalid', items), /보류/)
  assert.match(report(JSON.stringify(output), items, false, true), /보류/)
  assert.equal(reportWithLevel('invalid', items).level, undefined)
  assert.equal(reportWithLevel(JSON.stringify(output), items, true, true).level, '보류')
  assert.equal(reportWithLevel(JSON.stringify({ ...output, level: 'IM2' }), items, true).level, 'IM')
})
test('Audio statistics exclude leading and trailing quiet, and flag silence', () => {
  const pcm = new Float32Array(16000 * 6)
  assert.ok(measure(pcm, 'hello').lowSignal)
  pcm.fill(0.2, 16000, 32000)
  pcm.fill(0.2, 48000, 80000)
  const stats = measure(pcm, 'I I like it.')
  assert.equal(stats.adjacentRepeats, 1)
  assert.equal(stats.pausesOver800ms, 1)
  assert.equal(stats.pauseSeconds, 1)
  assert.equal(stats.wordsPerMinute, 60)
})
test('All grading adapters separate instructions and answers and handle supported response formats', async (t) => {
  const old = globalThis.fetch
  t.after(() => {
    globalThis.fetch = old
  })
  for (const provider of Object.keys(graders)) {
    const config = preset(graders, provider)
    globalThis.fetch = async (_, req) => {
      const body = JSON.parse(String(req?.body))
      const raw = body.input ?? body.contents?.[0].parts[0].text ?? body.messages.at(-1).content
      assert.deepEqual(JSON.parse(config.format === 'bedrock' ? raw[0].text : raw).responses, items)
      const system =
        body.instructions ??
        body.systemInstruction?.parts[0].text ??
        body.system?.[0]?.text ??
        body.system ??
        body.messages[0].content
      assert.ok(system.includes('ACTFL'))
      assert.ok(!system.includes(text))
      const content = JSON.stringify(output)
      return Response.json(
        {
          bedrock: { output: { message: { content: [{ text: content }] } } },
          cohere: { message: { content: [{ type: 'text', text: content }] } },
          responses: { output: [{ content: [{ text: content }] }] },
          claude: { content: [{ text: content }] },
          gemini: { candidates: [{ content: { parts: [{ text: content }] } }] },
          ollama: { message: { content } },
        }[config.format] ?? { choices: [{ message: { content } }] },
      )
    }
    const result = await assess(config, '', items, new AbortController().signal, { batch: true })
    assert.match(result.feedback, /등급 · IH/)
    assert.equal(result.level, 'IH')
  }
})

test('TimelyAI Claude uses the versioned endpoint and omits the direct-browser header', async (t) => {
  const base = 'https://hello.timelyai.io/api/v2/chat/direct/anthropic'
  const config = preset(graders, 'Anthropic Claude')
  t.mock.method(globalThis, 'fetch', async (url: URL, request: RequestInit) => {
    assert.equal(url.href, config.url.startsWith(base) ? base + '/v1/messages' : config.url)
    const headers = new Headers(request.headers)
    assert.equal(headers.get('anthropic-version'), '2023-06-01')
    assert.equal(headers.get('x-api-key'), 'test-key')
    assert.equal(headers.has('anthropic-dangerous-direct-browser-access'), !config.url.startsWith(base))
    return Response.json({ content: [{ text: JSON.stringify(output) }] })
  })

  const signal = new AbortController().signal
  await assess(config, 'test-key', items, signal, { batch: true })
  config.url = base + '/messages'
  await assess(config, 'test-key', items, signal, { batch: true })
  assert.equal(apiURL('claude', base + '/models').href, base + '/v1/models')
  assert.equal(apiURL('claude', base + '/v1/models').href, base + '/v1/models')
})

test('API errors retain the original response text with the API key redacted', async (t) => {
  const key = 'test+key'
  const config = preset(graders, 'Anthropic Claude')
  const raw = '{\n  "error": {"message": "Invalid test+key"},\n  "request_id": "req-123",\n  "extra": "test%2Bkey"\n}\n'
  let status = 403
  let response = raw
  t.mock.method(globalThis, 'fetch', async () => new Response(response, { status, statusText: status === 403 ? 'Forbidden' : 'OK' }))
  const run = () => assess(config, key, items, new AbortController().signal, { batch: true })
  const verify = (error: unknown) => {
    assert.ok(error instanceof APIError)
    assert.equal(error.status, status === 403 ? 403 : undefined)
    assert.deepEqual(error.response, { status, statusText: status === 403 ? 'Forbidden' : 'OK' })
    assert.match(error.detail, /Invalid \[API 키 숨김\]/)
    assert.equal(error.raw, raw.replace('test+key', '[API 키 숨김]').replace('test%2Bkey', '[API 키 숨김]'))
    assert.doesNotMatch(error.message, /test\+key/)
    return true
  }
  await assert.rejects(run(), verify)
  status = 200
  await assert.rejects(run(), verify)
  response = '<html>Unexpected response</html>'
  await assert.rejects(run(), (error: unknown) => {
    assert.ok(error instanceof APIError)
    assert.equal(error.kind, 'format')
    assert.equal(error.response?.status, 200)
    assert.equal(error.raw, response)
    return true
  })
})

test('Audio-capable grading sends numbered WAV attachments in each protocol format', async (t) => {
  const samples = new Float32Array([0.2, -0.2])
  const browserAPIs = {
    OfflineAudioContext: class {
      async decodeAudioData() {
        return { length: 2, numberOfChannels: 1, getChannelData: () => samples }
      }
    },
    FileReader: class {
      result = ''
      onload?: () => void
      async readAsDataURL(file: Blob) {
        this.result = 'data:audio/wav;base64,' + Buffer.from(await file.arrayBuffer()).toString('base64')
        this.onload?.()
      }
    },
  }
  for (const [name, value] of Object.entries(browserAPIs)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else Reflect.deleteProperty(globalThis, name)
    })
  }

  let request: any
  const fetch = t.mock.method(globalThis, 'fetch', async (_url: URL | RequestInfo, options?: RequestInit) => {
    request = JSON.parse(String(options?.body))
    return Response.json({ text: JSON.stringify(output) })
  })
  const signal = new AbortController().signal
  const blob = new Blob(['mock browser recording'])
  const audio = [{ number: 1, blob }, { number: 3, blob }]
  const options = { batch: true, audio }
  const chat = preset(graders, 'OpenAI Chat Completions')
  const responses = preset(graders, 'OpenAI Responses')
  const gemini = preset(graders, 'Google Gemini')
  assert.equal(supportsAudioInput(chat), false)
  assert.equal(supportsAudioInput({ ...chat, model: 'gpt-audio-mini', audioInput: false }), false)
  assert.equal(supportsAudioInput({ ...preset(graders, 'Anthropic Claude'), audioInput: true }), false)
  await assert.rejects(assess(chat, '', items, signal, options), /오디오 입력/)
  assert.equal(fetch.mock.callCount(), 0)

  await assess({ ...chat, model: 'gpt-audio-mini' }, '', items, signal, options)
  const content = request.messages[1].content
  assert.deepEqual(JSON.parse(content[0].text).responses, items)
  assert.deepEqual([content[1].text, content[3].text], ['1번 문항 녹음', '3번 문항 녹음'])
  const wav = content[2].input_audio.data
  assert.equal(content[2].type, 'input_audio')
  assert.equal(content[2].input_audio.format, 'wav')
  assert.equal(Buffer.from(wav, 'base64').toString('ascii', 0, 4), 'RIFF')

  await assess({ ...responses, audioInput: true }, '', items, signal, options)
  assert.deepEqual(request.input[0].content[2], { type: 'input_audio', audio_url: 'data:audio/wav;base64,' + wav })
  await assess(gemini, '', items, signal, options)
  assert.deepEqual(request.contents[0].parts[2], { inlineData: { mimeType: 'audio/wav', data: wav } })
})

test('Practice and whole-exam reports distinguish Korean IM bands with adjacent comparisons', () => {
  for (const [level, neighbor] of [
    ['IM1', 'IL'],
    ['IM1', 'IM2'],
    ['IM2', 'IM1'],
    ['IM2', 'IM3'],
    ['IM3', 'IM2'],
    ['IM3', 'IH'],
  ]) {
    const json = JSON.stringify({ ...output, level, boundary: neighbor + '와 비교한 근거' })
    for (const batch of [true, false]) {
      const result = report(json, items, batch)
      assert.ok(result.split('\n')[0].endsWith(' · ' + level))
      assert.match(result, /연습용 추정/)
      assert.match(report(json, items, batch, true), / · 보류/)
    }
  }
})
test('IM subdivision is withheld when comparison or original evidence is missing', () => {
  const grade = (overrides: Record<string, unknown>) =>
    report(JSON.stringify({ ...output, level: 'IM2', ...overrides }), items, true)
  for (const boundary of ['', null, 'IH와 차이가 있다', 'IM2에 해당한다']) {
    assert.match(grade({ boundary }), /^모의시험 추정 등급 · IM\n/)
  }
  assert.match(grade({ level: 'IM', boundary: '세부 근거 부족' }), /세부 판정 보류/)
  assert.match(grade({ level: 'IM4' }), /^모의시험 추정 등급 · 보류/)
  assert.match(grade({ boundary: 'IM3와 비교', evidence: [] }), /^모의시험 추정 등급 · 보류/)
})

test('Show grounded practice examples separately from the original and only for one answer', () => {
  const rewrite = 'I lived right by a park. I used to go there often.'
  const result = (pattern: string, evidence = output.evidence, batch = false) =>
    report(JSON.stringify({ ...output, rewrite, pattern, evidence }), items, batch)
  assert.match(result('right by'), /다시 써 볼 표현\nright by/)
  assert.doesNotMatch(result('invented'), /다시 써 볼 표현/)
  assert.doesNotMatch(result('right by', []), /연습 예시/)
  assert.doesNotMatch(result('right by', output.evidence, true), /연습 예시/)
})

test('only single routine answers use the routine comparison examples', async t => {
  const systems: string[] = []
  t.mock.method(globalThis, 'fetch', async (_: URL, init: RequestInit) => {
    const { messages } = JSON.parse(String(init.body))
    systems.push(messages[0].content)
    return Response.json({ choices: [{ message: { content: JSON.stringify(output) } }] })
  })
  const routine = entry({ en: 'What do you usually do?', type: '일상' }, { text }, 1)
  const run = (rows: typeof items, options = {}) =>
    assess(preset(graders), '', rows, new AbortController().signal, options)
  await run([routine])
  await run([routine, ...items], { batch: true })
  await run([routine], { warmup: true })
  await run([items[0]])
  assert.match(systems[0], /중심 사례의 의미 관계/)
  assert.doesNotMatch(systems[0], /여러 상위 과제/)
  assert.match(systems[1], /여러 상위 과제/)
  for (const other of systems.slice(1)) assert.doesNotMatch(other, /soundproof rooms/)
})
