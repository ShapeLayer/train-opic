import type { Profile } from './connections.ts'

export interface ProtectedKey {
  version: 2
  salt: number[]
  iv: number[]
  ciphertext: number[]
}

const encoder = new TextEncoder()
type Binding = Pick<Profile, 'id' | 'base' | 'auth' | 'provider'>
function context(p: Binding) {
  return encoder.encode(JSON.stringify(['opic-key-v2', p.id, p.provider, p.base, p.auth]))
}

// Only the non-extractable PBKDF2 key is retained during the unlocked session.
export function passwordKey(password: string) {
  if (!crypto.subtle) throw Error('암호화 저장에는 HTTPS 또는 localhost가 필요합니다.')
  return crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'])
}
function derive(material: CryptoKey, salt: Uint8Array<ArrayBuffer>) {
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function protectKey(
  profile: Binding,
  secret: string,
  password: string | CryptoKey,
): Promise<ProtectedKey> {
  if (
    !secret ||
    (typeof password === 'string' && (password.trim().length < 12 || password.trim() === secret))
  )
    throw Error('API 키와 다른 12자 이상의 앱 암호를 입력하세요.')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await derive(typeof password === 'string' ? await passwordKey(password) : password, salt)
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: context(profile) },
    key,
    encoder.encode(secret),
  )
  return { version: 2, salt: [...salt], iv: [...iv], ciphertext: [...new Uint8Array(encrypted)] }
}

export async function unlockKey(profile: Profile, password: string | CryptoKey) {
  const box = profile.protectedKey
  if (box?.version !== 2) throw Error('지원하지 않는 저장 형식입니다.')
  const material = typeof password === 'string' ? await passwordKey(password) : password
  try {
    const key = await derive(material, new Uint8Array(box.salt))
    const data = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(box.iv), additionalData: context(profile) },
      key,
      new Uint8Array(box.ciphertext),
    )
    return new TextDecoder().decode(data)
  } catch {
    throw Error('암호가 맞지 않거나 저장된 연결 정보가 변경되었습니다.')
  }
}
