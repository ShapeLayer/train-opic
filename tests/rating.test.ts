import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { entry } from '../src/analysis/assessment.ts'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { connection, endpoint, evaluate, loadCases, probe } from '../tools/rating.ts'

test('offline grading only accepts loopback and remote grading requires HTTPS', () => {
  assert.equal(endpoint('local', 'http://127.0.0.1:1234'), 'http://127.0.0.1:1234/')
  assert.throws(() => endpoint('local', 'https://127.0.0.1.example'))
  assert.throws(() => endpoint('local', 'http://127.0.0.1@evil.example'))
  assert.throws(() => endpoint('api', 'http://example.com'))
  assert.equal(endpoint('api', 'https://example.com'), 'https://example.com/')
})

test('grade through the app, keep labels out of requests and count abstentions', async t => {
  const item = entry({ en: 'Describe your home.', type: '묘사' }, { text: 'My room is blue.' }, 1)
  let calls = 0
  t.mock.method(globalThis, 'fetch', async (_: URL, init: RequestInit) => {
    const { messages } = JSON.parse(String(init.body))
    assert.deepEqual(JSON.parse(messages[1].content), { responses: [item] })
    const content = JSON.stringify({
      function: 'a', accuracy: 'b', context: 'c', textType: 'd', level: 'IM2', boundary: 'IM3',
      evidence: [{ number: 1, quote: calls++ ? 'missing' : 'blue' }],
    })
    return Response.json({ choices: [{ message: { content } }] })
  })
  const summary = await evaluate([{ item, provisional: false, expected: 'IM2' }, { item, provisional: false, expected: 'AL' }],
    connection('local', { RATING_MODEL: 'mock' }))
  assert.deepEqual(summary, {
    total: 2, exact: 1, accuracy: 0.5, confusion: { IM2: { IM2: 1 }, AL: { 보류: 1 } },
  })
})

test('validate real PCM duration, integrity and uniqueness before contacting a model', t => {
  const dir = mkdtempSync(join(tmpdir(), 'opic-rating-'))
  t.after(() => rmSync(dir, { recursive: true }))
  mkdirSync(join(dir, 'audio'))
  const wav = Buffer.alloc(32044)
  wav.write('RIFF')
  wav.writeUInt32LE(32036, 4)
  wav.write('57415645666d74201000000001000100803e0000007d00000200100064617461', 8, 'hex')
  wav.writeUInt32LE(32000, 40)
  for (let i = 0; i < 10000; i++) wav.writeInt16LE(Math.round(5000 * Math.sin(i / 8)), 44 + i * 2)
  const answerAudio = {
    path: 'audio/clip.wav', start: 1, end: 2, sha256: createHash('sha256').update(wav).digest('hex'),
  }
  const sample = {
    id: 'a', videoId: 'abcdefghijk', channel: 'example', labelEvidence: 'example',
    level: 'IH', type: '묘사', question: 'What color?', transcript: 'Blue.', answerAudio,
  }
  const manifest = join(dir, 'cases.json')
  writeFileSync(join(dir, answerAudio.path), wav)
  writeFileSync(manifest, JSON.stringify([sample]))
  assert.equal(loadCases(dir)[0].item.observations?.seconds, 1)
  writeFileSync(manifest, JSON.stringify([sample, { ...sample, id: 'b' }]))
  assert.throws(() => loadCases(dir), /중복/)
  answerAudio.end = 3
  writeFileSync(manifest, JSON.stringify([sample]))
  assert.throws(() => loadCases(dir), /구간/)
  writeFileSync(join(dir, answerAudio.path), wav.subarray(1))
  assert.throws(() => loadCases(dir), /해시/)
})

for (const [provider, keyName, host, header, path] of [
  ['openai', 'OPENAI_API_KEY', 'api.openai.com', 'authorization'],
  ['openai-compatible', 'OPENAI_COMPATIBLE_API_KEY', 'custom.example', 'authorization'],
  ['timelyai', 'TIMELYGPT_API_KEY', 'hello.timelyai.io', 'authorization', 'openai/v1/chat/completions'],
  ['timelyai-responses', 'TIMELYGPT_API_KEY', 'hello.timelyai.io', 'authorization', 'openai/v1/responses'],
  ['timelyai-solar', 'TIMELYGPT_API_KEY', 'hello.timelyai.io', 'authorization', 'upstage/v1/chat/completions'],
  ['timelyai-claude', 'TIMELYGPT_API_KEY', 'hello.timelyai.io', 'x-api-key', 'anthropic/v1/messages'],
  ['timelyai-gemini', 'TIMELYGPT_API_KEY', 'hello.timelyai.io', 'x-goog-api-key', 'google/v1beta/models/test-model:generateContent'],
  ['anthropic', 'ANTHROPIC_API_KEY', 'api.anthropic.com', 'x-api-key'],
  ['google', 'GOOGLE_API_KEY', 'generativelanguage.googleapis.com', 'x-goog-api-key'],
]) {
  test(provider + ' probe uses the selected credentials, model and response format', async t => {
    const client = connection('api', {
      RATING_PROVIDER: provider, RATING_MODEL: 'test-model', RATING_URL: 'https://custom.example/v1/chat/completions',
      RATING_KEY: 'legacy', [keyName]: 'selected',
    })
    t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
      assert.equal(url.hostname, host)
      if (path) assert.equal(url.pathname, '/api/v2/chat/direct/' + path)
      assert.equal(init.redirect, 'error')
      const headers = new Headers(init.headers)
      assert.equal(headers.get(header), header === 'authorization' ? 'Bearer selected' : 'selected')
      const body = JSON.parse(String(init.body))
      const text = '{"level":"보류","evidence":[]}'
      if (client.config.format === 'gemini') {
        assert.match(url.pathname, /models\/test-model:generateContent$/)
        assert.ok(body.systemInstruction && body.contents[0].parts[0].text)
        return Response.json({ candidates: [{ content: { parts: [{ text }] } }] })
      }
      assert.equal(body.model, 'test-model')
      if (client.config.format === 'responses') {
        assert.ok(body.input && body.instructions)
        return Response.json({ output: [{ content: [{ text }] }] })
      }
      if (client.config.format === 'claude') {
        assert.ok(headers.has('anthropic-version') && body.system && body.max_tokens)
        assert.equal(body.messages[0].role, 'user')
        return Response.json({ content: [{ type: 'text', text }] })
      }
      assert.equal(body.messages[0].role, 'system')
      return Response.json({ choices: [{ message: { content: text } }] })
    })
    assert.equal((await probe(client)).connected, true)
  })
}

test('isolate offline credentials and reject incomplete provider settings', () => {
  const client = connection('local', { RATING_PROVIDER: 'google', GOOGLE_API_KEY: 'private',
    RATING_KEY: 'remote', RATING_URL: 'https://example.com', RATING_MODEL: 'cloud' })
  assert.equal(client.key, '')
  assert.equal(client.config.model, 'local-model')
  assert.throws(() => connection('api', { RATING_PROVIDER: 'anthropic', OPENAI_API_KEY: 'wrong' }))
  assert.throws(() => connection('api', { RATING_PROVIDER: 'timelyai', OPENAI_COMPATIBLE_API_KEY: 'wrong' }))
  assert.throws(() => connection('api', { RATING_PROVIDER: 'unknown' }))
  assert.throws(() => connection('api', { RATING_PROVIDER: 'openai-compatible', RATING_MODEL: 'model' }))
  assert.throws(() => connection('local', { RATING_LOCAL_URL: 'https://example.com' }))
})

test('CLI probe loads .env without a dataset, honors shell priority and skips .env in CI', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'opic-probe-'))
  t.after(() => rmSync(cwd, { recursive: true }))
  writeFileSync(join(cwd, '.env'), 'RATING_PROVIDER=openai\nOPENAI_API_KEY=file-secret\n')
  writeFileSync(join(cwd, 'mock.mjs'), `
    globalThis.fetch = async (url, init) => {
      if (init.headers.get('authorization') !== 'Bearer ' + process.env.EXPECT) throw Error('wrong key')
      return Response.json({ choices: [{ message: { content: '{"level":"보류"}' } }] })
    }
  `)
  const script = fileURLToPath(new URL('../tools/rating.ts', import.meta.url))
  const run = (env: NodeJS.ProcessEnv) => spawnSync(process.execPath,
    ['--import', './mock.mjs', script, 'probe'], { cwd, env, encoding: 'utf8' })
  const file = run({ EXPECT: 'file-secret' })
  assert.equal(file.status, 0, file.stderr)
  assert.doesNotMatch(file.stdout + file.stderr, /file-secret/)
  assert.equal(run({ EXPECT: 'shell-secret', OPENAI_API_KEY: 'shell-secret' }).status, 0)
  assert.equal(run({ EXPECT: 'file-secret', CI: 'true' }).status, 1)
})

test('temporary 503 can recover but authentication errors stop the run', async t => {
  const client = connection('local', {})
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    if (calls === 1) return new Response(null, { status: 503 })
    if (calls === 2) return Response.json({ choices: [{ message: { content: '{"level":"보류"}' } }] })
    return new Response(null, { status: 401 })
  })
  assert.equal((await probe(client)).connected, true)
  await assert.rejects(probe(client), /401/)
  assert.equal(calls, 3)
})
