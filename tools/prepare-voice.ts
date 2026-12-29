// Run after editing English prompts or examples. Only phoneme IDs are precomputed.
import { bank } from '../src/questions/questions.ts'
import { readFile, writeFile } from 'node:fs/promises'
import { KokoroTTS } from 'kokoro-js'
const {
  model: { vocab },
} = JSON.parse(await readFile(new URL('tokenizer.json', import.meta.url), 'utf8'))
const tokenizer = (phones: string) => ({
  input_ids: [0, ...Array.from(phones, (p) => vocab[p]).filter(Number.isInteger), 0],
})
const frontend = new KokoroTTS(null, tokenizer)
frontend.generate_from_ids = (ids) => ids
const sentences: Record<string, number[][]> = {}
for (const text of new Set(bank.flatMap((q) => [q.en, q.sample]))) {
  const parts = text.replaceAll('’', "'").split(/(?<=[.!?])\s+/)
  sentences[text] = []
  for (const part of parts) {
    const ids = await frontend.generate(part, { voice: 'af_heart' })
    if (ids.length <= 2 || ids.length > 511) throw Error(part)
    sentences[text].push(ids)
  }
}
await writeFile(new URL('../public/voice/tokens.json', import.meta.url), JSON.stringify(sentences))
console.log(Object.keys(sentences).length, 'texts')
