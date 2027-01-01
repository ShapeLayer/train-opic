import { ml_kem768 } from '@noble/post-quantum/ml-kem.js'
import type { Profile } from './connections.ts'

interface KeyBox {
  salt: number[]
  iv: number[]
  ciphertext: number[]
}

interface QuantumKeyBox extends KeyBox {
  version: 3
  seedIv: number[]
  wrappedSeed: number[]
  kemCiphertext: number[]
}

export type ProtectedKey = (KeyBox & { version: 2 }) | QuantumKeyBox
export const minAppPasswordLength = 6
export const meetsAppPasswordMinimum = (password: string) => [...password.trim()].length >= minAppPasswordLength
export const supportedKey = (box?: ProtectedKey) => box?.version === 2 || box?.version === 3

const encoder = new TextEncoder()
type Binding = Pick<Profile, 'id' | 'base' | 'auth' | 'provider'>
function context(p: Binding, domain: 'opic-key-v2' | 'opic-key-v3-seed' | 'opic-key-v3-payload') {
  return encoder.encode(JSON.stringify([domain, p.id, p.provider, p.base, p.auth]))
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

async function importSharedKey(secret: Uint8Array<ArrayBuffer>) {
  try {
    return await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt', 'decrypt'])
  } finally {
    secret.fill(0)
  }
}

export async function protectKey(
  profile: Binding,
  secret: string,
  password: string | CryptoKey,
): Promise<QuantumKeyBox> {
  if (
    !secret ||
    (typeof password === 'string' && (!meetsAppPasswordMinimum(password) || password.trim() === secret))
  )
    throw Error(`API 키와 다른 ${minAppPasswordLength}자 이상의 앱 암호를 입력하세요.`)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const seedIv = crypto.getRandomValues(new Uint8Array(12))
  const wrappingKey = await derive(typeof password === 'string' ? await passwordKey(password) : password, salt)
  const seed = crypto.getRandomValues(new Uint8Array(64))
  try {
    // The password protects the randomly generated ML-KEM seed. The KEM secret protects the API key.
    const { publicKey, secretKey } = ml_kem768.keygen(seed)
    secretKey.fill(0)
    const { cipherText, sharedSecret } = ml_kem768.encapsulate(publicKey)
    const key = await importSharedKey(sharedSecret)
    const wrappedSeed = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: seedIv, additionalData: context(profile, 'opic-key-v3-seed') },
      wrappingKey,
      seed,
    )
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: context(profile, 'opic-key-v3-payload') },
      key,
      encoder.encode(secret),
    )
    return {
      version: 3, salt: [...salt], iv: [...iv], ciphertext: [...new Uint8Array(encrypted)],
      seedIv: [...seedIv], wrappedSeed: [...new Uint8Array(wrappedSeed)], kemCiphertext: [...cipherText],
    }
  } finally {
    seed.fill(0)
  }
}

async function unwrapSharedKey(profile: Binding, box: QuantumKeyBox, wrappingKey: CryptoKey) {
  const seed = new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(box.seedIv), additionalData: context(profile, 'opic-key-v3-seed') },
    wrappingKey,
    new Uint8Array(box.wrappedSeed),
  ))
  try {
    const { secretKey } = ml_kem768.keygen(seed)
    try {
      return await importSharedKey(ml_kem768.decapsulate(new Uint8Array(box.kemCiphertext), secretKey))
    } finally {
      secretKey.fill(0)
    }
  } finally {
    seed.fill(0)
  }
}

export async function unlockKey(profile: Profile, password: string | CryptoKey) {
  const box = profile.protectedKey
  if (box?.version !== 2 && box?.version !== 3) throw Error('지원하지 않는 저장 형식입니다.')
  const material = typeof password === 'string' ? await passwordKey(password) : password
  try {
    const wrappingKey = await derive(material, new Uint8Array(box.salt))
    const key = box.version === 3 ? await unwrapSharedKey(profile, box, wrappingKey) : wrappingKey
    const data = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(box.iv),
        additionalData: context(profile, box.version === 3 ? 'opic-key-v3-payload' : 'opic-key-v2'),
      },
      key,
      new Uint8Array(box.ciphertext),
    )
    return new TextDecoder().decode(data)
  } catch {
    throw Error('암호가 맞지 않거나 저장된 연결 정보가 변경되었습니다.')
  }
}
