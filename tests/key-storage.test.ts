import assert from 'node:assert/strict'
import test from 'node:test'
import { createProfile, providers, store } from '../src/ai/connections.ts'
import { protectKey, unlockKey } from '../src/ai/key-storage.ts'

const profile = { ...createProfile(providers[0]), id: 'sample', needsKey: true }
const secret = 'test-api-key-value'
const password = 'example passphrase only for tests'

test('Protected keys are bound to the connection and require the original passphrase', async () => {
  const protectedKey = await protectKey(profile, secret, password)
  const saved = { ...profile, protectedKey }
  assert.equal(await unlockKey(saved, password), secret)
  assert.notDeepEqual(await protectKey(profile, secret, password), protectedKey)
  await assert.rejects(unlockKey(saved, 'incorrect'))
  await assert.rejects(unlockKey({ ...saved, base: 'https://example.org' }, password))
  await assert.rejects(protectKey(profile, secret, 'short'))
  protectedKey.ciphertext[0] ^= 1
  await assert.rejects(unlockKey(saved, password))
})
test('Persist only ciphertext, lock after reload, and prevent stale tabs restoring removed keys', async () => {
  let value: string | null = null
  const storage = {
    getItem: () => value,
    setItem: (_: string, v: string) => {
      value = v
    },
  }
  const original = store(storage)
  original.upsert({ ...profile, protectedKey: await protectKey(profile, secret, password) }, secret, 'ai')
  assert.equal(original.keys.ai, secret)
  const serialized = String(value)
  assert.ok(!serialized.includes(secret) && !serialized.includes(password))
  const reopened = store(storage)
  assert.equal(reopened.keys.ai, '')
  await reopened.unlock(password)
  assert.equal(reopened.keys.ai, secret)
  reopened.lock()
  assert.equal(reopened.keys.ai, '')
  reopened.remove(profile.id)
  assert.throws(() => original.save())
  assert.equal(store(storage).state.profiles.length, 0)
})
test('A failed persistent write does not change the in-memory selection or key', () => {
  const c = store({
    getItem: () => null,
    setItem: () => {
      throw Error('quota')
    },
  })
  assert.throws(() => c.upsert(profile, secret, 'ai'))
  assert.equal(c.state.ai, null)
  assert.equal(c.state.profiles.length, 0)
  assert.equal(c.key(profile.id), '')
})

test('Plain storage requires explicit opt-in and switching modes removes the old copy', async () => {
  let value: string | null = null
  const storage = {
    getItem: () => value,
    setItem: (_: string, v: string) => {
      value = v
    },
  }
  const c = store(storage)
  c.upsert(profile, secret, 'ai')
  assert.equal(store(storage).keys.ai, '')
  c.upsert(profile, secret, 'ai', true)
  const restored = store(storage)
  assert.equal(restored.keys.ai, secret)
  const saved = restored.state.profiles[0]
  restored.upsert({ ...saved, protectedKey: await protectKey(saved, secret, password) }, secret)
  assert.ok(!String(value).includes(secret))
  assert.equal(store(storage).keys.ai, '')
  assert.throws(() => restored.upsert(restored.state.profiles[0], secret, 'ai', true))
  restored.upsert(profile, secret, 'ai', true)
  restored.upsert(restored.state.profiles[0], secret)
  assert.ok(!String(value).includes(secret))
  assert.equal(store(storage).keys.ai, '')
})

function memoryStorage() {
  let data: string | null = null
  return {
    getItem: () => data,
    setItem: (_: string, v: string) => {
      data = v
    },
  }
}
const second = { ...profile, id: 'another' }
test('One app password unlocks both roles with independent salts and IVs', async () => {
  const storage = memoryStorage()
  const c = store(storage)
  await c.saveEncrypted(profile, secret, password, 'ai')
  await c.saveEncrypted(second, 'second-secret', '', 'stt')
  const [a, b] = c.state.profiles.map((p) => p.protectedKey!)
  assert.notDeepEqual(a.salt, b.salt)
  assert.notDeepEqual(a.iv, b.iv)
  for (const text of [password, secret, 'second-secret']) assert.ok(!storage.getItem()!.includes(text))
  const fresh = store(storage)
  assert.ok(fresh.requiresUnlock('ai') && fresh.requiresUnlock('stt'))
  await assert.rejects(fresh.unlock('incorrect'))
  await fresh.unlock(password, () => false)
  assert.equal(fresh.unlocked, false)
  await fresh.unlock(password)
  assert.equal(fresh.keys.ai, secret)
  assert.equal(fresh.keys.stt, 'second-secret')
  fresh.lock()
  assert.equal(fresh.keys.ai, '')
  assert.equal(fresh.keys.stt, '')
})
test('Unsupported encrypted records cannot set the app password or trigger a prompt', async () => {
  const storage = memoryStorage()
  const c = store(storage)
  c.upsert({ ...profile, protectedKey: await protectKey(profile, secret, password) }, secret, 'ai')
  const data = JSON.parse(storage.getItem()!)
  data.profiles[0].protectedKey.version = 1
  storage.setItem('', JSON.stringify(data))
  const fresh = store(storage)
  assert.equal(fresh.requiresUnlock('ai'), false)
  assert.equal(fresh.configured(), false)
  await assert.rejects(fresh.unlock(password))
  assert.equal(fresh.keys.ai, '')
  assert.equal(storage.getItem(), JSON.stringify(data))
})
