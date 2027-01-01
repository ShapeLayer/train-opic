import test from 'node:test'
import assert from 'node:assert/strict'
import { packStudy, unpackStudy } from '../src/storage/study-backup.ts'
import { measure } from '../src/analysis/timing.ts'
const text = 'I mean, um, yes.'
const blob = new File([new Uint8Array([0, 1, 2, 255])], '녹음.wav', { type: 'audio/wav' })
const answer = {
  id: 3,
  date: 45,
  text: 'edited',
  original: text,
  metrics: measure(new Float32Array(16000), text),
  feedback: '평가',
  level: 'IH' as const,
  blob,
}
const session = { date: 50, ids: [3, 2, 1], dates: [45, null, 44], feedback: '종합 평가', level: 'IM2' as const }
const backup = packStudy({
  answers: [
    answer,
    { id: 1, date: 44, text: '', blob: new Blob(['abc'], { type: 'audio/webm;codecs=opus' }) },
  ],
  sessions: [session],
})
test('Backup restores recordings, timing and exam references without encoding audio as text', async () => {
  const { answers, sessions } = await unpackStudy(backup, 4)
  assert.deepEqual(sessions, [session])
  assert.deepEqual(answers[0].metrics, answer.metrics)
  assert.equal(answers[0].feedback, '평가')
  assert.equal(answers[0].level, 'IH')
  assert.equal(answers[0].original, text)
  assert.equal(answers[0].text, 'edited')
  assert.equal((answers[0].blob as File).name, blob.name)
  assert.deepEqual(await answers[0].blob!.arrayBuffer(), await blob.arrayBuffer())
  assert.equal(await answers[1].blob!.text(), 'abc')
  assert.equal(answers[1].blob!.type, 'audio/webm;codecs=opus')
})
test('Deleted answers stay unanswered in an imported exam', async () => {
  const { sessions } = await unpackStudy(packStudy({ answers: [answer], sessions: [session] }), 4)
  assert.deepEqual(sessions[0].dates, [45, null, null])
})
test('Reject invalid files, question references, duplicates and unsafe metrics before writing', async () => {
  for (const invalid of [
    new Blob(['{}']),
    backup.slice(0, -1),
    new Blob([backup, 'x']),
    packStudy({ answers: [answer, answer], sessions: [] }),
    packStudy({ answers: [answer], sessions: [{ ...session, ids: [1, 2, 3] }] }),
    packStudy({ answers: [{ ...answer, metrics: { seconds: '<img>' as unknown as number } }], sessions: [] }),
    packStudy({ answers: [{ ...answer, level: '보류' as typeof answer.level }], sessions: [] }),
  ])
    await assert.rejects(unpackStudy(invalid, 4))
  await assert.rejects(unpackStudy(backup, 3))
})

import { selectedStudy, mergeAnswer } from '../src/storage/study-backup.ts'
import { createProfile, providers, store, migrate } from '../src/ai/connections.ts'
import { portableSettings } from '../src/storage/backup-settings.ts'

test('Recording and written history can be exported separately and recombined without data loss', async () => {
  const source = { answers: [answer], sessions: [session] }
  const audio = await unpackStudy(packStudy(selectedStudy(source, true, false)), 5)
  const review = await unpackStudy(packStudy(selectedStudy(source, false, true)), 5)
  assert.equal(audio.answers[0].text, '')
  assert.equal(audio.answers[0].feedback, undefined)
  assert.equal(audio.answers[0].level, undefined)
  assert.equal(audio.sessions.length, 0)
  assert.equal(review.answers[0].blob, undefined)
  assert.equal(review.sessions[0].feedback, session.feedback)
  for (const [a, b] of [
    [audio, review],
    [review, audio],
  ]) {
    const result = mergeAnswer(a.answers[0], b.answers[0], false)!
    assert.equal(result.text, answer.text)
    assert.equal(result.level, answer.level)
    assert.deepEqual(await result.blob!.arrayBuffer(), await blob.arrayBuffer())
    assert.equal(mergeAnswer(result, b.answers[0], false), null)
    assert.ok(mergeAnswer(result, b.answers[0], true)?.blob)
  }
  assert.deepEqual(selectedStudy(source, false, false), { answers: [], sessions: [] })
})
test('Settings backups preserve saved key modes and exclude temporary keys', async () => {
  const values = new Map<string, string>()
  const storage = {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => values.set(k, v),
    removeItem: (k: string) => values.delete(k),
  }
  const c = store(storage)
  const profile = (i: number) => ({ ...createProfile(providers[i]), id: 'profile' + i, needsKey: true })
  const password = 'testing password for backups'
  await c.saveEncrypted(profile(0), 'encrypted-test-key', password, 'stt')
  c.upsert(profile(1), 'plain-test-key', 'ai', true)
  c.upsert(profile(2), 'memory-test-key')
  const file = packStudy({
    answers: [],
    sessions: [],
    bookmarks: [2, 4],
    settings: { connections: c.state, voice: 'system' },
  })
  const manifest = await file.text()
  for (const secret of ['encrypted-test-key', 'memory-test-key', password])
    assert.ok(!manifest.includes(secret))
  assert.ok(manifest.includes('plain-test-key'))
  const result = await unpackStudy(file, 5)
  assert.deepEqual(result.bookmarks, [2, 4])
  assert.deepEqual(result.settings!.connections.profiles[0].protectedKey, c.state.profiles[0].protectedKey)
  c.restorePreferences(result.settings!.connections, result.settings!.voice)
  assert.equal(c.unlocked, false)
  assert.equal(c.keys.ai, 'plain-test-key')
  assert.equal(c.key('profile2'), '')
  assert.equal(c.keys.stt, '')
  assert.equal(values.get('opic-voice'), '"system"')
  const reopened = store(storage)
  await reopened.unlock(password)
  assert.equal(reopened.keys.stt, 'encrypted-test-key')
  assert.equal(reopened.keys.ai, 'plain-test-key')
  assert.equal(reopened.key('profile2'), '')
  result.settings!.connections.profiles[0].plainKey = 'conflict'
  assert.throws(() => portableSettings(result.settings!))
})
test('All provider defaults round-trip and invalid settings and bookmarks are rejected', async () => {
  const connections = migrate()
  connections.profiles = providers.map((p, i) => ({ ...createProfile(p), id: 'srv-' + i }))
  const openAI = connections.profiles[0]
  const model = openAI.routes.ai.models[0]
  model.audioInput = true
  connections.ai = { id: openAI.id, model: model.id }
  const settings = { connections, voice: 'instant' }
  const portable = portableSettings(settings).connections
  assert.equal(portable.profiles.length, providers.length)
  const restored = store({ getItem: () => JSON.stringify(portable), setItem() {} })
  assert.equal(restored.config.ai.audioInput, true)
  connections.profiles[0].base = 'https://example.org/?api_key=invalid'
  assert.throws(() => portableSettings(settings))
  await assert.rejects(unpackStudy(packStudy({ answers: [], sessions: [], bookmarks: [1337] }), 5))
})
