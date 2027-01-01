import { settingKeys } from '../settings/settings-reset.ts'
import {
  type ProtectedKey, meetsAppPasswordMinimum, minAppPasswordLength, passwordKey, protectKey, supportedKey, unlockKey,
} from './key-storage.ts'
import type { Config } from './api.ts'
export type Provider = ReturnType<typeof provider>
export interface Model {
  id: string
  name: string
  audioInput?: boolean
}
export interface Profile {
  id: string
  provider: string
  name: string
  base: string
  auth: string
  needsKey?: boolean
  protectedKey?: ProtectedKey
  plainKey?: string
  routes: Record<string, { format: string; path: string; models: Model[]; auth?: string; disabled?: boolean }>
}
type Selection =
  | { local: string; id?: never; model?: never; route?: never }
  | { id: string; model: string; local?: never; route?: string }
  | null
export type ConnectionState = { profiles: Profile[]; stt: Selection; ai: Selection }
import { compatibleServers, graders, timelyGraders, transcribers, preset } from './api.ts'

export const authTypes = [
  'Bearer',
  'Token',
  'api-key',
  'x-api-key',
  'x-goog-api-key',
  'xi-api-key',
  'Ocp-Apim-Subscription-Key',
]
export function checkedUrl(value: string) {
  if (!URL.canParse(value)) throw Error('올바른 기본 URL을 입력하세요.')
  const url = new URL(value)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hash ||
    [...url.searchParams.keys()].some((k) => /^(key|api[-_]?key|token|access_token)$/i.test(k))
  )
    throw Error('인증 정보가 없는 HTTP 또는 HTTPS 주소를 입력하세요.')
  return value.trim().replace(/\/$/, '')
}

export const protocols: Record<string, string> = {
  bedrock: '/model/{model}/converse',
  cohere: '/chat',
  raw: '',
  chat: '/chat/completions',
  responses: '/responses',
  audio: '/audio/transcriptions',
  voxtral: '/audio/transcriptions',
  ollama: '/api/chat',
  claude: '/messages',
  gemini: '/models/{model}:generateContent',
  cpp: '/inference',
  eleven: '/speech-to-text',
}
const route = (source: typeof graders, name: string | null) => (name ? preset(source, name) : undefined)
function provider(label: string, ai: string | null, stt: string | null, description: string) {
  const routes: Record<string, Config | undefined> = { ai: route(graders, ai), stt: route(transcribers, stt) }
  const main = routes.ai || routes.stt!
  const suffix = protocols[main.format]
  const base = suffix && main.url.endsWith(suffix) ? main.url.slice(0, -suffix.length) : main.url
  return { label, base, auth: main.auth, routes, description }
}
export const customProvider = '사용자지정'
export const providers = [
  provider('OpenAI', 'OpenAI Chat Completions', 'OpenAI', 'GPT · Whisper'),
  provider('Anthropic', 'Anthropic Claude', null, 'Claude · Messages API'),
  provider('Google Gemini', 'Google Gemini', 'Google Gemini', 'Gemini · 텍스트 및 음성'),
  provider('DeepSeek', 'DeepSeek', null, 'DeepSeek Chat'),
  provider('LM Studio', 'LM Studio', null, '로컬 OpenAI 호환 서버'),
  provider('Ollama', 'Ollama', null, '로컬 Ollama Chat'),
  provider(
    customProvider,
    'OpenAI 호환 · vLLM / llama.cpp / LiteLLM',
    '로컬 · OpenAI 호환',
    'OpenAI Compatible 등 기본 URL로 직접 연결',
  ),
  provider('OpenAI Responses', 'OpenAI Responses', null, 'Responses API'),
  ...Object.keys(timelyGraders).map((name) => provider(name, name, null, timelyGraders[name][2])),
  provider('Mistral', 'Mistral', 'Mistral Voxtral', 'Mistral · Voxtral'),
  ...['Azure OpenAI', 'OpenRouter', 'Together AI', 'Cohere', 'xAI'].map((name) =>
    provider(name, name, null, graders[name][2] || 'Chat API'),
  ),
  provider('Amazon Bedrock', 'Amazon Bedrock', null, 'Converse · Bedrock API 키'),
  provider('Google Vertex AI', 'Google Vertex AI', 'Google Vertex AI', 'Gemini · Google Cloud 액세스 토큰'),
  ...Object.keys(compatibleServers).map((name) =>
    provider(name, name, null, new URL(compatibleServers[name]).host),
  ),
  ...['ElevenLabs', 'Azure Speech', 'Deepgram', 'whisper.cpp'].map((name) =>
    provider(name, null, name, transcribers[name][2] || '음성 API'),
  ),
]
export const formats = {
  chat: 'OpenAI Compatible',
  responses: 'OpenAI Responses',
  claude: 'Anthropic Messages',
  gemini: 'Google Gemini',
  ollama: 'Ollama Chat',
  cohere: 'Cohere Chat v2',
  bedrock: 'Amazon Bedrock Converse',
}
export const speechFormats = {
  audio: 'OpenAI Transcriptions',
  gemini: 'Google Gemini',
  voxtral: 'Mistral Voxtral',
  eleven: 'ElevenLabs Speech to Text',
  raw: 'Deepgram / Azure Speech (WAV)',
  cpp: 'whisper.cpp',
}
export type Role = 'ai' | 'stt'
export function routesFor(profile: Profile, role: Role) {
  return Object.entries(profile.routes).filter(
    ([id, r]) => (id === role || id.startsWith(role + '-')) && !r.disabled,
  )
}
export function defaultAuth(format: string) {
  return (
    ({ claude: 'x-api-key', gemini: 'x-goog-api-key', eleven: 'xi-api-key' } as Record<string, string>)[
      format
    ] ?? 'Bearer'
  )
}
export function newRoute(format: string): Profile['routes'][string] {
  return {
    format,
    path: protocols[format],
    models: [{ id: format === 'audio' ? 'whisper-1' : '', name: '' }],
  }
}
export const roles: Record<string, string> = { stt: '음성 전사', ai: 'AI 채점' }
export const localModels = { tiny: 'Tiny · 빠른 속도', base: 'Base · 균형', small: 'Small · 고품질' }

export function createProfile(p: Provider, protocol?: string): Profile {
  const routes: Profile['routes'] = {}
  for (const [role, r] of Object.entries(p.routes)) {
    if (!r) continue
    routes[role] = { format: r.format, path: r.url.slice(p.base.length), models: [{ id: r.model, name: '' }] }
  }
  if (protocol) {
    const ai = Object.hasOwn(formats, protocol)
    const stt = protocol === 'chat' || Object.hasOwn(speechFormats, protocol)
    for (const [role, enabled] of Object.entries({ stt, ai })) {
      if (!enabled) {
        delete routes[role]
        continue
      }
      const format = role === 'stt' && protocol === 'chat' ? 'audio' : protocol
      routes[role] = newRoute(format)
    }
  }
  return {
    id: '',
    provider: p.label,
    name: p.label,
    base: p.base,
    auth: protocol ? defaultAuth(protocol) : p.auth,
    routes,
  }
}
export function endpoint(profile: Profile, role: string) {
  const { base, routes } = profile
  const path = routes[role].path
  if (!path) return base
  const u = new URL(base)
  u.pathname = u.pathname.replace(/\/+$/, '') + path
  return u.href.replaceAll('%7Bmodel%7D', '{model}')
}
export function migrate(old?: Record<string, Config>) {
  const state: ConnectionState = { profiles: [], stt: { local: 'base' }, ai: null }
  if (!old) return state
  for (const role of ['ai', 'stt'] as const) {
    const r = old[role]
    if (!r) continue
    if (r.format === 'local') {
      state.stt = { local: r.model }
      continue
    }
    const p = providers.find((p) => p.routes[role]?.name === r.name)
    if (!p) continue
    const profile = createProfile(p)
    profile.id = 'previous-' + role
    profile.name = r.name
    profile.auth = r.auth
    if (r.url !== endpoint(profile, role)) {
      profile.base = r.url
      profile.routes = { [role]: { ...profile.routes[role], path: '' } }
    }
    profile.routes[role].models = [{ id: r.model, name: '' }]
    state.profiles.push(profile)
    state[role] = { id: profile.id, model: r.model }
  }
  return state
}
export function store(storage: Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>) {
  const secrets = new Map<string, string>()
  let lastSaved = storage.getItem('opic-connections')
  const state: ConnectionState =
    JSON.parse(lastSaved || 'null') ?? migrate(JSON.parse(storage.getItem('opic-config') || 'null'))
  for (const profile of state.profiles) {
    if (profile.protectedKey) delete profile.plainKey
    else if (profile.plainKey) secrets.set(profile.id, profile.plainKey)
    if (!['사용자 지정', '로컬 · OpenAI 호환', customProvider].includes(profile.provider)) continue
    if (profile.name === profile.provider || profile.name === '로컬 · OpenAI 호환')
      profile.name = customProvider
    profile.provider = customProvider
  }
  function checkCurrent() {
    if (storage.getItem('opic-connections') !== lastSaved)
      throw Error('다른 탭에서 설정을 변경했습니다. 새로고침 후 다시 시도하세요.')
  }
  function save() {
    checkCurrent()
    const next = JSON.stringify(state)
    storage.setItem('opic-connections', next)
    lastSaved = next
  }
  function commit(change: () => void) {
    const previous = structuredClone(state)
    try {
      change()
      save()
    } catch (error) {
      Object.assign(state, previous)
      throw error
    }
  }
  let sessionKey: CryptoKey | undefined
  let generation = 0
  const configured = () => state.profiles.some((p) => supportedKey(p.protectedKey))
  function lock() {
    generation++
    sessionKey = undefined
    for (const p of state.profiles) if (p.protectedKey) secrets.delete(p.id)
  }
  async function unlock(password: string, active = () => true) {
    const epoch = generation
    const saved = lastSaved
    const material = await passwordKey(password)
    const opened = new Map<string, string>()
    const upgrades = new Map<string, ProtectedKey>()
    for (const p of state.profiles) {
      if (!active() || epoch !== generation) return
      if (!supportedKey(p.protectedKey)) continue
      let key: string
      try {
        key = await unlockKey(p, material)
      } catch {
        continue
      }
      opened.set(p.id, key)
      if (p.protectedKey?.version === 2) upgrades.set(p.id, await protectKey(p, key, material))
    }
    if (!active() || epoch !== generation) return
    if (!opened.size) throw Error('앱 암호가 맞지 않거나 저장한 키를 열 수 없습니다.')
    if (saved !== lastSaved) throw Error('암호를 확인하는 동안 설정이 변경되었습니다. 다시 시도하세요.')
    checkCurrent()
    if (upgrades.size) replaceProtectedKeys(upgrades)
    sessionKey = material
    for (const [id, key] of opened) secrets.set(id, key)
  }
  async function saveEncrypted(
    profile: Profile,
    secret: string,
    password: string,
    selectRole?: Role,
    active = () => true,
  ) {
    const epoch = generation
    if (configured() && !sessionKey) await unlock(password, active)
    if (!active() || epoch !== generation) return
    if (!sessionKey && (!meetsAppPasswordMinimum(password) || password.trim() === secret))
      throw Error(`API 키와 다른 ${minAppPasswordLength}자 이상의 앱 암호를 입력하세요.`)
    const material = sessionKey ?? (await passwordKey(password))
    const box = await protectKey(profile, secret, material)
    if (!active() || epoch !== generation) return
    upsert({ ...profile, protectedKey: box }, secret, selectRole)
    sessionKey = material
  }
  async function changePassword(current: string, next: string, active = () => true) {
    const profiles = state.profiles.filter((p) => supportedKey(p.protectedKey))
    if (!profiles.length) throw Error('설정된 앱 공통 암호가 없습니다.')
    if (!meetsAppPasswordMinimum(next)) throw Error(`새 암호는 ${minAppPasswordLength}자 이상이어야 합니다.`)
    if (current === next) throw Error('현재 암호와 다른 새 암호를 입력하세요.')
    checkCurrent()
    const saved = lastSaved
    const epoch = generation
    const oldMaterial = await passwordKey(current)
    const newMaterial = await passwordKey(next)
    const replacements = new Map<string, ProtectedKey>()
    for (const profile of profiles) {
      if (!active()) return
      const secret = await unlockKey(profile, oldMaterial).catch(() => {
        throw Error('현재 앱 암호가 맞지 않거나 저장된 키를 모두 열 수 없습니다.')
      })
      if (!active()) return
      if (secret === next.trim()) throw Error('API 키와 다른 새 암호를 입력하세요.')
      replacements.set(profile.id, await protectKey(profile, secret, newMaterial))
    }
    if (!active()) return
    if (saved !== lastSaved || epoch !== generation)
      throw Error('암호를 확인하는 동안 설정이 변경되었습니다. 다시 시도하세요.')
    replaceProtectedKeys(replacements)
    lock()
  }
  function replaceProtectedKeys(replacements: ReadonlyMap<string, ProtectedKey>) {
    commit(() => {
      state.profiles = state.profiles.map((profile) => {
        const protectedKey = replacements.get(profile.id)
        return protectedKey ? { ...profile, protectedKey } : profile
      })
    })
  }
  function selected(role: 'ai' | 'stt'): Config {
    const s = state[role]
    if (s?.local) return { ...preset(transcribers), model: s.local }
    const p = state.profiles.find((p) => p.id === s?.id)
    const id = s?.route ?? role
    const route = p?.routes[id]
    if (!s?.id || !p || !route || route.disabled)
      return { name: '미사용', format: 'none', model: '', auth: '', url: '' }
    const model = route.models.find((m) => m.id === s.model)
    return {
      name: p.name,
      model: s.model,
      auth: route.auth || p.auth,
      format: route.format,
      url: endpoint(p, id),
      ...(role === 'ai' && model?.audioInput !== undefined ? { audioInput: model.audioInput } : {}),
    }
  }
  function removeSelection(role: 'ai' | 'stt') {
    state[role] = role === 'ai' ? null : { local: 'base' }
  }
  function upsert(profile: Profile, key: string, selectRole?: Role, allowPlain = false) {
    profile = { ...profile }
    delete profile.plainKey
    if (allowPlain) {
      if (!key || profile.protectedKey) throw Error('평문 저장 설정을 확인하세요.')
      profile.plainKey = key
    }
    commit(() => {
      const idx = state.profiles.findIndex((p) => p.id === profile.id)
      if (idx < 0) state.profiles.push(profile)
      else state.profiles[idx] = profile
      for (const role of ['ai', 'stt'] as const) {
        if (state[role]?.id !== profile.id) continue
        const route = profile.routes[state[role]?.route ?? role]
        const models = route?.disabled ? undefined : route?.models
        if (!models) removeSelection(role)
        else if (!models.some((m) => m.id === state[role]!.model)) state[role]!.model = models[0].id
      }
      if (selectRole) state[selectRole] = { id: profile.id, model: profile.routes[selectRole].models[0].id }
    })
    secrets.set(profile.id, key)
    if (!configured()) sessionKey = undefined
  }
  function remove(id: string) {
    commit(() => {
      state.profiles = state.profiles.filter((p) => p.id !== id)
      for (const role of ['ai', 'stt'] as const) if (state[role]?.id === id) removeSelection(role)
    })
    secrets.delete(id)
    if (!configured()) sessionKey = undefined
  }
  return {
    state,
    restorePreferences(next: ConnectionState, voice: string) {
      checkCurrent()
      if (!storage.removeItem) throw Error('설정 저장소를 이용할 수 없습니다.')
      const previous = settingKeys.map((key) => [key, storage.getItem(key)] as const)
      const serialized = JSON.stringify(next)
      try {
        storage.setItem('opic-connections', serialized)
        storage.setItem('opic-voice', JSON.stringify(voice))
        storage.removeItem('opic-config')
        storage.removeItem('opic-defer-voice')
      } catch (error) {
        for (const [key, value] of previous) {
          if (value === null) storage.removeItem(key)
          else storage.setItem(key, value)
        }
        throw error
      }
      lastSaved = serialized
      lock()
      secrets.clear()
      Object.assign(state, next)
      for (const profile of state.profiles) if (profile.plainKey) secrets.set(profile.id, profile.plainKey)
    },
    reset() {
      checkCurrent()
      if (!storage.removeItem) throw Error('설정 삭제를 지원하지 않는 저장소입니다.')
      // Clear legacy preferences first so they cannot be restored on the next load.
      for (const key of settingKeys) storage.removeItem(key)
      lastSaved = null
      lock()
      secrets.clear()
      Object.assign(state, migrate())
    },
    select(role: Role, selection: Selection) {
      commit(() => {
        state[role] = selection
      })
    },
    lock,
    unlock,
    configured,
    saveEncrypted,
    changePassword,
    get unlocked() {
      return !!sessionKey
    },
    requiresUnlock(role: Role) {
      const id = state[role]?.id
      return (
        !!id && !secrets.has(id) && state.profiles.some((p) => p.id === id && supportedKey(p.protectedKey))
      )
    },
    save,
    upsert,
    remove,
    key: (id: string) => secrets.get(id) || '',
    config: {
      get stt() {
        return selected('stt')
      },
      get ai() {
        return selected('ai')
      },
    },
    keys: {
      get stt() {
        return secrets.get(state.stt?.id ?? '') || ''
      },
      get ai() {
        return secrets.get(state.ai?.id ?? '') || ''
      },
    },
  }
}
