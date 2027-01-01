import test from 'node:test'
import assert from 'node:assert/strict'
import { providers, store, endpoint, createProfile, migrate } from '../src/ai/connections.ts'
import { graders, transcribers, preset } from '../src/ai/api.ts'

test('All provider routes resolve to the existing API endpoints', () => {
  for (const p of providers) {
    const draft = createProfile(p)
    for (const [role, r] of Object.entries(p.routes)) {
      if (r) assert.equal(new URL(endpoint(draft, role)).href, new URL(r.url).href, p.label)
    }
  }
})
test('Keep original user-defined endpoints during migration', () => {
  const old = {
    ai: { ...preset(graders), url: 'http://localhost:9876/model', model: 'x' },
    stt: preset(transcribers),
  }
  const s = migrate(old)
  assert.equal(endpoint(s.profiles[0], 'ai'), old.ai.url)
  assert.equal(s.ai?.model, 'x')
  assert.equal(s.stt?.local, 'base')
})
test('Two tasks can share one profile, then be reassigned independently. API keys stay in memory.', () => {
  const db = new Map<string, string>()
  const storage = {
    getItem: (k: string) => db.get(k) ?? null,
    setItem: (k: string, v: string) => db.set(k, v),
  }
  const c = store(storage)
  const p = { ...createProfile(providers[0]), id: 'first' }
  c.upsert(p, 'test-token')
  c.state.ai = { id: p.id, model: 'chat' }
  c.state.stt = { id: p.id, model: 'speech' }
  c.save()
  assert.equal(c.keys.ai, c.keys.stt)
  assert.equal(c.config.ai.model, 'chat')
  assert.equal(c.config.stt.model, 'speech')
  assert.equal(c.config.stt.format, 'audio')
  assert.equal(c.config.ai.format, 'chat')
  assert.ok(!db.get('opic-connections')!.includes('test-token'))
  const restored = store(storage)
  assert.equal(restored.keys.stt, '')
  assert.equal(restored.config.stt.model, 'speech')
  const other = { ...createProfile(providers[1]), id: 'second' }
  c.upsert(other, 'other-key')
  c.state.ai = { id: other.id, model: 'claude' }
  assert.equal(c.keys.ai, 'other-key')
  assert.equal(c.keys.stt, 'test-token')
  c.remove('first')
  assert.equal(c.config.stt.format, 'local')
  assert.equal(c.keys.ai, 'other-key')
  c.remove('second')
  assert.equal(c.config.ai.format, 'none')
})

test('TimelyAI and OpenAI Compatible keep independent URLs and keys when switching graders', () => {
  const db = new Map<string, string>()
  const connections = store({
    getItem: (key) => db.get(key) ?? null,
    setItem: (key, value) => db.set(key, value),
  })
  const timely = createProfile(providers.find((p) => p.label === 'TimelyAI · OpenAI')!)
  timely.id = 'timely'
  const custom = createProfile(providers.find((p) => p.label === '사용자지정')!)
  custom.id = 'custom'
  custom.base = 'https://custom.example/v1'
  custom.routes.ai.models[0].id = 'custom-model'
  connections.upsert(timely, 'timely-key')
  connections.upsert(custom, 'custom-key')
  for (const profile of [timely, custom, timely]) {
    connections.state.ai = { id: profile.id, model: profile.routes.ai.models[0].id }
    connections.save()
    assert.equal(connections.keys.ai, profile.id + '-key')
    assert.equal(connections.config.ai.url, profile.base + '/chat/completions')
  }
})

test('사용자지정 keeps the local transcription endpoint and saved connection names', () => {
  const custom = providers.filter((p) => p.label === '사용자지정')
  assert.equal(custom.length, 1)
  assert.ok(!providers.some((p) => p.label === '로컬 · OpenAI 호환'))
  const draft = createProfile(custom[0], 'audio')
  assert.equal(endpoint(draft, 'stt'), 'http://localhost:8000/v1/audio/transcriptions')
  const previous = { ...draft, id: 'old', provider: '로컬 · OpenAI 호환', name: '내 서버' }
  const stored = JSON.stringify({ profiles: [previous], stt: { id: 'old', model: 'whisper-1' }, ai: null })
  const c = store({ getItem: () => stored, setItem: () => {} })
  assert.equal(c.state.profiles[0].provider, '사용자지정')
  assert.equal(c.config.stt.name, '내 서버')
  assert.equal(c.config.stt.url, endpoint(draft, 'stt'))
})

test('Multiple protocols can share a model ID, and disabling LLM retains the transcription route', () => {
  const data = new Map<string, string>()
  const area = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
  }
  const c = store(area)
  const profile = createProfile(providers[0])
  profile.id = 'server'
  profile.base = 'https://example.org/v1'
  profile.routes['ai-2'] = { ...profile.routes.ai, format: 'claude', path: '/messages', auth: 'x-api-key' }
  c.upsert(profile, 'test-key')
  c.state.ai = { id: profile.id, model: profile.routes.ai.models[0].id, route: 'ai-2' }
  c.state.stt = { id: profile.id, model: profile.routes.stt.models[0].id }
  c.save()
  const restored = store(area)
  assert.equal(restored.config.ai.format, 'claude')
  assert.equal(restored.config.ai.auth, 'x-api-key')
  assert.equal(restored.config.ai.url, 'https://example.org/v1/messages')
  assert.equal(restored.config.stt.auth, 'Bearer')
  profile.routes.ai.disabled = profile.routes['ai-2'].disabled = true
  restored.upsert(profile, 'test-key')
  assert.equal(restored.state.ai, null)
  assert.equal(restored.config.stt.url, 'https://example.org/v1/audio/transcriptions')
})

test('Settings reset removes saved and in-memory keys while keeping study progress', async () => {
  const db = new Map([
    ['opic-config', '{}'],
    ['opic-voice', '"system"'],
    ['opic-defer-voice', '1'],
    ['opic-microphone', 'usb'],
    ['opic-speaker', 'headphones'],
    ['opic-id', '4'],
    ['opic-marks', '[4]'],
    ['other-app', 'untouched'],
  ])
  const storage = {
    getItem: (k: string) => db.get(k) ?? null,
    setItem: (k: string, v: string) => db.set(k, v),
    removeItem: (k: string) => db.delete(k),
  }
  const c = store(storage)
  const original = c.state
  const draft = createProfile(providers[0])
  c.upsert({ ...draft, id: 'plain' }, 'plain-key', 'ai', true)
  c.upsert({ ...draft, id: 'temporary' }, 'session-key')
  await c.saveEncrypted({ ...draft, id: 'encrypted' }, 'secret', 'sample-password', 'stt')
  const stale = store(storage)
  c.reset()
  assert.equal(c.state, original)
  assert.deepEqual(c.state, migrate())
  assert.deepEqual(store(storage).state, migrate())
  assert.deepEqual([...db.keys()], ['opic-id', 'opic-marks', 'other-app'])
  for (const id of ['plain', 'temporary', 'encrypted']) assert.equal(c.key(id), '')
  assert.equal(c.unlocked, false)
  assert.equal(c.config.ai.format, 'none')
  assert.equal(c.config.stt.model, 'base')
  c.select('stt', { local: 'tiny' })
  assert.throws(() => stale.reset(), /다른 탭/)
  assert.equal(store(storage).state.stt?.local, 'tiny')
})
