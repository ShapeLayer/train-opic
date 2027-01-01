import {
  authTypes,
  checkedUrl,
  formats,
  localModels,
  speechFormats,
  type ConnectionState,
  type Profile,
} from '../ai/connections.ts'
import { voiceOptions } from '../voice/player.ts'

export interface BackupSettings {
  connections: ConnectionState
  voice: string
}
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error('백업에 유효하지 않은 설정이 있습니다.')
}
function bytes(value: number[], length?: number) {
  return (
    Array.isArray(value) &&
    (length === undefined ? value.length > 16 : value.length === length) &&
    value.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  )
}

// Rebuild the portable subset instead of serializing the browser's settings store.
function portableProfile(p: Profile): Profile {
  requireValid(
    typeof p.id === 'string' &&
      /^[a-z0-9_-]+$/.test(p.id) &&
      typeof p.name === 'string' &&
      typeof p.provider === 'string',
  )
  requireValid(typeof p.base === 'string' && checkedUrl(p.base) && authTypes.includes(p.auth))
  const routes: Profile['routes'] = {}
  for (const [id, r] of Object.entries(p.routes)) {
    requireValid(
      /^(ai|stt)(-\d+)?$/.test(id) &&
        typeof r.format === 'string' &&
        Object.hasOwn(id.startsWith('ai') ? formats : speechFormats, r.format),
    )
    requireValid(
      typeof r.path === 'string' && (!r.path || (/^\/(?!\/)/.test(r.path) && !/[?#\\]/.test(r.path))),
    )
    requireValid(r.auth === undefined || r.auth === '' || authTypes.includes(r.auth))
    requireValid(Array.isArray(r.models) && (r.disabled || r.models.length))
    const models = r.models.map((m) => {
      requireValid(typeof m.id === 'string' && typeof m.name === 'string')
      requireValid(m.audioInput === undefined || typeof m.audioInput === 'boolean')
      return { id: m.id, name: m.name, ...(m.audioInput !== undefined ? { audioInput: m.audioInput } : {}) }
    })
    routes[id] = { format: r.format, path: r.path, auth: r.auth, disabled: !!r.disabled, models }
  }
  const profile: Profile = {
    id: p.id,
    name: p.name,
    provider: p.provider,
    base: p.base,
    auth: p.auth,
    routes,
    needsKey: !!(p.needsKey || p.protectedKey || p.plainKey),
  }
  if (p.plainKey !== undefined) {
    requireValid(
      p.protectedKey === undefined && typeof p.plainKey === 'string' && p.plainKey.trim().length > 0,
    )
    profile.plainKey = p.plainKey
  }
  if (p.protectedKey) {
    const box = p.protectedKey
    const { version, salt, iv, ciphertext } = box
    requireValid(bytes(salt, 16) && bytes(iv, 12) && bytes(ciphertext))
    if (version === 3) {
      const { seedIv, wrappedSeed, kemCiphertext } = box
      requireValid(bytes(seedIv, 12) && bytes(wrappedSeed, 80) && bytes(kemCiphertext, 1088))
      profile.protectedKey = { version, salt, iv, ciphertext, seedIv, wrappedSeed, kemCiphertext }
    } else {
      requireValid(version === 2)
      profile.protectedKey = { version, salt, iv, ciphertext }
    }
  }
  return profile
}

export function portableSettings(value: BackupSettings): BackupSettings {
  const { connections, voice } = value
  requireValid(
    typeof voice === 'string' && Object.hasOwn(voiceOptions, voice) && Array.isArray(connections.profiles),
  )
  const profiles = connections.profiles.map(portableProfile)
  requireValid(new Set(profiles.map((p) => p.id)).size === profiles.length)
  const state: ConnectionState = { profiles, ai: null, stt: null }
  for (const role of ['ai', 'stt'] as const) {
    const selection = connections[role]
    if (selection === null) continue
    if (selection.local) {
      requireValid(
        role === 'stt' && typeof selection.local === 'string' && Object.hasOwn(localModels, selection.local),
      )
      state.stt = { local: selection.local }
      continue
    }
    const profile = profiles.find((p) => p.id === selection.id)
    const route = selection.route ?? role
    requireValid(profile && typeof route === 'string' && (route === role || route.startsWith(role + '-')))
    const api = profile.routes[route]
    requireValid(
      typeof selection.model === 'string' &&
        api &&
        !api.disabled &&
        api.models.some((m) => m.id === selection.model),
    )
    state[role] = { id: profile.id, model: selection.model, route }
  }
  return { connections: state, voice }
}
