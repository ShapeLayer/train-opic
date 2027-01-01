import test from 'node:test'
import assert from 'node:assert/strict'
import { entry, coverage, report, measure } from '../src/analysis/assessment.ts'
import { assess, preset, graders } from '../src/ai/api.ts'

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
    assert.match(result, /등급 · IH/)
  }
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
