import { english } from './english.ts'

export const languages = { ko: '한국어', en: 'English' } as const
export type Locale = keyof typeof languages
const storageKey = 'opic-locale'
export const localeEvents = new EventTarget()

export function isLocale(value: unknown): value is Locale {
  return value === 'ko' || value === 'en'
}

let locale: Locale = /^en(?:-|$)/i.test(globalThis.navigator?.language ?? '') ? 'en' : 'ko'
try {
  const stored = globalThis.localStorage?.getItem(storageKey)
  if (isLocale(stored)) locale = stored
} catch {
  // The language can still be changed for this page when storage is unavailable.
}

export function currentLocale() {
  return locale
}

export function setLocale(next: Locale) {
  if (locale === next) return
  locale = next
  try {
    globalThis.localStorage?.setItem(storageKey, next)
  } catch {
    // Keep the current page's selection.
  }
  localeEvents.dispatchEvent(new Event('change'))
}

export function t(source: string, values?: Record<string, string | number>) {
  const text = locale === 'en' && Object.hasOwn(english, source) ? english[source] : source
  return values ? text.replace(/\{(\w+)\}/g, (token, key) => String(values[key] ?? token)) : text
}
