// The decoder always produces mono 16 kHz PCM. Times are seconds from the recording start.
export interface Span {
  start: number
  end: number
}
export interface Word extends Span {
  word: string
}
export interface Token {
  word: string
  timing?: Span
  filler?: 'sound' | 'phrase'
  repeat?: boolean
}
export interface Marker {
  index: number
  length: number
  kind: 'sound' | 'phrase' | 'repeat'
}
export interface Timeline {
  tokens: Token[]
  markers: Marker[]
  pauses: Span[]
  windows: (Span & { wpm: number })[]
  first: number | null
  last: number | null
  activeWpm: number | null
  timed: number
}
export interface Metrics {
  seconds: number
  lowSignal?: boolean
  wordCount?: number
  wordsPerMinute?: number | null
  pausesOver800ms?: number
  pauseSeconds?: number
  adjacentRepeats?: number
  timeline?: Timeline
}
const round = (x: number) => Math.round(x * 1000) / 1000
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const object = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}

// Only accept explicit word boundaries. Never spread a segment's time across its words.
export function readWords(response: unknown): Word[] {
  const data = object(response)
  const channels = object(data.results).channels
  const alts = Array.isArray(channels) ? object(channels[0]).alternatives : null
  const deep = Array.isArray(alts) ? object(alts[0]).words : null
  const azure = Array.isArray(data.NBest) ? object(data.NBest[0]).Words : null
  const source =
    data.words ??
    deep ??
    azure ??
    (Array.isArray(data.segments)
      ? data.segments.flatMap((seg) => {
          const entry = object(seg)
          return Array.isArray(entry.words) ? entry.words : entry.type === 'word' ? [entry] : []
        })
      : [])
  const words: Word[] = []
  if (!Array.isArray(source)) return words
  for (const row of source) {
    const r = object(row)
    if (r.type === 'spacing' || r.type === 'audio_event') continue
    const text = r.word ?? r.text ?? r.Word ?? r.punctuated_word
    if (typeof text !== 'string' || !text.trim() || /\s/.test(text.trim())) continue
    const start = typeof r.Offset === 'number' ? r.Offset / 1e7 : r.start
    if (typeof start !== 'number' || !Number.isFinite(start) || start < 0) continue
    const end = typeof r.Duration === 'number' ? start + r.Duration / 1e7 : r.end
    if (typeof end !== 'number' || !Number.isFinite(end) || end <= start) continue
    if (round(end) > round(start)) words.push({ word: text.trim(), start: round(start), end: round(end) })
  }
  return words
}

// Keep punctuation and unmatched text, including words omitted by a provider's timestamp list.
function align(text: string, words: Word[], duration: number) {
  const tokens: Token[] = (text.match(/\S+/g) ?? []).map((word) => ({ word }))
  let j = 0,
    previous = -1
  for (let i = 0; i < tokens.length && j < words.length; i++) {
    const key = clean(tokens[i].word)
    if (!key) continue
    if (key !== clean(words[j].word)) {
      // Don't steal a repeated word across an omitted interjection.
      if (tokens.slice(i + 1, i + 5).some((t) => clean(t.word) === clean(words[j].word))) continue
      const offset = words.slice(j, j + 6).findIndex((w) => clean(w.word) === key)
      if (offset < 0) continue
      j += offset
    }
    const { start, end } = words[j++]
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      start <= previous ||
      start >= duration ||
      end <= start
    )
      continue
    tokens[i].timing = { start: round(start), end: round(Math.min(end, duration)) }
    previous = start
  }
  return tokens
}
const phrases = [
  'you know',
  'i mean',
  'let me think',
  'let me see',
  'how do i put it',
  'what i mean is',
  'well',
  'actually',
  'basically',
  'like',
].map((x) => x.split(' '))
function mark(tokens: Token[]) {
  const keys = tokens.map((t) => clean(t.word))
  const markers: Marker[] = []
  let until = 0
  for (const [i, key] of keys.entries()) {
    if (!key) continue
    if (key === keys[i - 1]) {
      markers.push({ index: i, length: 1, kind: 'repeat' })
      tokens[i].repeat = true
    }
    if (i < until) continue
    const sound = /^(?:u+m+|u+h+|e+r+m*|e+h+|h+m+|m+h+m+|a+h+)$/.test(key)
    const match = phrases.find((parts) => parts.every((v, k) => keys[i + k] === v))
    if (!sound && !match) continue
    // Avoid common literal uses. Ambiguous discourse markers are candidates, not errors.
    if (key === 'like' && /^(?:look|sound|feel|taste|smell|seem)(?:s|ed|ing)?$/.test(keys[i - 1])) continue
    if (key === 'like' && !/[,;:!?]$/.test(tokens[i].word) && !/[,;:!?]$/.test(tokens[i - 1]?.word ?? ''))
      continue
    if (key === 'well' && i > 0 && !/[,;:!?]$/.test(tokens[i].word) && !/[.!?]$/.test(tokens[i - 1].word))
      continue
    if (key === 'you' && ['do', 'did', 'can'].includes(keys[i - 1])) continue
    const length = match?.length ?? 1,
      kind = sound ? 'sound' : 'phrase'
    markers.push({ index: i, length, kind })
    until = i + length
    for (let k = i; k < until; k++) tokens[k].filler = kind
  }
  return markers
}
export function measure(samples: Float32Array, text: string, rawWords: Word[] = []): Metrics {
  const seconds = samples.length / 16000
  const levels: number[] = []
  for (let i = 0; i < samples.length; i += 320) {
    let energy = 0
    const end = Math.min(samples.length, i + 320)
    for (let j = i; j < end; j++) energy += samples[j] ** 2
    levels.push(Math.sqrt(energy / (end - i)))
  }
  const sorted = [...levels].sort((a, b) => a - b)
  const peak = sorted[Math.floor(sorted.length * 0.95)] || 0
  const threshold = Math.max(
    0.003,
    peak * 0.09,
    Math.min(peak * 0.35, (sorted[Math.floor(sorted.length * 0.1)] || 0) * 1.8),
  )
  const tokens = align(text, rawWords, seconds)
  const markers = mark(tokens)
  const stamps = tokens.flatMap((t) => (t.timing ? [t.timing] : []))
  const timeline: Timeline = {
    tokens,
    markers,
    pauses: [],
    windows: [],
    first: null,
    last: null,
    activeWpm: null,
    timed: stamps.length,
  }
  const count = tokens.filter((t) => clean(t.word)).length
  const result: Metrics = {
    seconds: round(seconds),
    wordCount: count,
    timeline,
    adjacentRepeats: markers.filter((m) => m.kind === 'repeat').length,
  }
  const first = levels.findIndex((v) => v >= threshold)
  if (first < 0) return { ...result, lowSignal: true }
  let last = first,
    quiet = 0
  for (let i = first + 1; i < levels.length; i++) {
    if (levels[i] < threshold) continue
    if (i - last - 1 >= 40) {
      timeline.pauses.push({ start: (last + 1) / 50, end: i / 50 })
      quiet += i - last - 1
    }
    last = i
  }
  timeline.first = first / 50
  timeline.last = Math.min(seconds, (last + 1) / 50)
  const duration = timeline.last - timeline.first,
    active = duration - quiet / 50
  timeline.activeWpm = active >= 3 ? Math.round((count * 60) / active) : null
  // Comparable windows, merging a short tail into the preceding interval.
  if (count && stamps.length / count >= 0.9 && duration >= 3) {
    let cursor = 0
    for (let from = timeline.first; from < timeline.last;) {
      const to: number = timeline.last - from < 13 ? timeline.last : from + 10
      const begin = cursor
      while (cursor < stamps.length && (stamps[cursor].start < to || to === timeline.last)) cursor++
      timeline.windows.push({
        start: round(from),
        end: round(to),
        wpm: Math.round(((cursor - begin) * 60) / (to - from)),
      })
      from = to
    }
  }
  return {
    ...result,
    wordsPerMinute: duration >= 3 ? Math.round((count * 60) / duration) : null,
    pausesOver800ms: timeline.pauses.length,
    pauseSeconds: quiet / 50,
  }
}
export function nearby(t: Timeline, p: Span) {
  const middle = (p.start + p.end) / 2
  const next = t.tokens.findIndex((w) => w.timing && w.timing.start >= middle)
  return next < 0 ? t.tokens.length : next
}
export function observations(metrics: Metrics, batch: boolean) {
  const { timeline: t, ...summary } = metrics
  if (!t || metrics.lowSignal) return summary
  const limit = batch ? 6 : 20
  const context = (i: number, n: number) =>
    t.tokens
      .slice(Math.max(i - 3, 0), i + n + 3)
      .map((w) => w.word)
      .join(' ')
  const pauses = [...t.pauses].sort((a, b) => b.end - b.start - (a.end - a.start)).slice(0, limit)
  return {
    ...summary,
    firstSoundSeconds: t.first,
    wpmExcludingLongPauses: t.activeWpm,
    timedWords: t.timed,
    soundCandidates: t.markers.filter((m) => m.kind === 'sound').length,
    phraseCandidates: t.markers.filter((m) => m.kind === 'phrase').length,
    fillerCandidates: t.markers.filter((m) => m.kind !== 'repeat').length,
    examples: t.markers.slice(0, limit).map(({ index: i, length: n, kind }) => ({
      kind,
      phrase: t.tokens
        .slice(i, i + n)
        .map((w) => w.word)
        .join(' '),
      context: context(i, n),
      start: t.tokens[i].timing?.start,
      end: t.tokens[i + n - 1].timing?.end,
    })),
    longestQuiet: pauses.map((p) => ({
      ...p,
      ...(t.timed && nearby(t, p) < t.tokens.length
        ? { beforeWord: nearby(t, p) + 1, context: context(nearby(t, p), 0) }
        : {}),
    })),
    pace: t.windows.slice(0, batch ? 12 : 36).map((w) => [w.start, w.end, w.wpm]),
  }
}
