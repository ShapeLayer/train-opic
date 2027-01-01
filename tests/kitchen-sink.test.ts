import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { measure } from '../src/analysis/timing.ts'
import { bank } from '../src/questions/questions.ts'
import { header, questionCard, tabs } from '../src/ui/ui.ts'
const read = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
test('The static kitchen sink loads application styles in the same order', () => {
  const styles = (name: string) => Array.from(read(name).matchAll(/href="([^"]+\.css)"/g), (m) => m[1])
  assert.deepEqual(styles('tests/kitchen-sink.html'), [...styles('public/index.html'), './kitchen-sink.css'])
})
test('Every literal HTML element and input type in studio templates has a sample', () => {
  const shared = ['src/ui/menu', 'src/ui/ui', 'src/ui/answer-player', 'src/analysis/timeline', 'src/storage/cache-view', 'src/settings/settings-reset', 'src/storage/study-storage']
  const templates = (names: string[]) => [...shared, ...names].map((name) => read(name + '.ts')).join('\n')
  const app = templates(['src/app', 'src/settings/settings', 'src/settings/key-prompt', 'src/storage/model-cache'])
  const sink = templates(['tests/kitchen-sink'])
  for (const re of [
    /<(?!string>|boolean>|number>|void>)([a-z][a-z0-9-]*)(?=[ >])/g,
    /<input [^>]*?type="([a-z]+)"/g,
  ]) {
    const values = (s: string) => new Set(Array.from(s.matchAll(re), (m) => m[1]))
    const seen = values(sink)
    assert.deepEqual(
      [...values(app)].filter((tag) => !seen.has(tag)),
      [],
    )
  }
})
test('Shared tabs, question and review examples render the intended states', () => {
  for (const [id] of tabs) {
    const html = header(id)
    assert.equal(html.match(/aria-current="page"/g)?.length, 1)
    assert.ok(!html.includes('undefined'))
  }
  assert.match(questionCard(bank[0], false, 1), /id="translation" hidden/)
  assert.doesNotMatch(questionCard(bank[0], true, 1), /id="translation" hidden/)
  assert.deepEqual(measure(new Float32Array(16000), bank[0].en).timeline?.markers, [])
})
test('Main action text and selected navigation meet the 4.5:1 contrast target', () => {
  const css = read('public/styles/style.css')
  const rgb = (value: string) => value.match(/[a-f\d]{2}/gi)!.map((hex) => parseInt(hex, 16))
  const token = (key: string) => rgb(css.match(new RegExp('--' + key + ': (#[a-f0-9]{6})'))![1])
  const lightness = (color: number[]) =>
    color
      .map((v) => v / 255)
      .reduce(
        (sum, v, i) =>
          sum + [0.2126, 0.7152, 0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
        0,
      )
  const contrast = (fg: number[], bg: number[]) => (lightness(bg) + 0.05) / (lightness(fg) + 0.05)
  for (const name of ['primary', 'primary-hover', 'danger']) {
    const overlay = rgb(css.match(/background-image: linear-gradient\((#[a-f0-9]{8})/i)![1])
    const top = token(name).map((c, i) => c + ((overlay[i] - c) * overlay[3]) / 255)
    assert.ok(contrast(top, [255, 255, 255]) >= 4.5, name)
  }
  assert.ok(contrast(token('accent'), rgb('ffe9d6')) >= 4.5)
})
