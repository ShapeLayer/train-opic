import test from 'node:test'
import assert from 'node:assert/strict'
import { storageRows, summary } from '../src/storage/cache-view.ts'
import { settingsBytes } from '../src/settings/settings-reset.ts'

test('One storage chart counts recordings and text separately and groups models by role', () => {
  const entry = { id: 1, date: 5, text: '학습' }
  const data = { answers: [{ ...entry, blob: new Blob(['abc']) }], sessions: [] }
  const models = ['tiny', 'kokoro', 'base', 'af_heart'].map((id, i) => ({
    id,
    title: id,
    color: '#000',
    description: 'model',
    voice: i % 2 === 1,
    bytes: 400 - i,
    remove: async () => {},
  }))
  const rows = storageRows(data, models, 10)
  assert.deepEqual(
    rows.map((x) => x.id),
    ['audio', 'history', 'kokoro', 'af_heart', 'tiny', 'base', 'settings'],
  )
  assert.equal(rows[0].bytes, 3)
  assert.equal(rows[1].bytes, new Blob([JSON.stringify(entry)]).size)
  const html = summary(rows)
  assert.equal(html.match(/class="cache-bar"/g)?.length, 1)
  assert.equal(html.match(/data-tip=/g)?.length, rows.length)
  assert.equal(html.match(/선택 항목 삭제/g)?.length, 1)
  assert.ok(!html.includes('학습"'))
})
test('Empty and unavailable entries are not selectable and have no graph segment', () => {
  const rows = storageRows({ answers: [], sessions: [] }, null, 0)
  assert.equal(rows.length, 4)
  assert.ok(rows.every((row) => row.disabled))
  assert.ok(!summary(rows).includes('data-tip='))
  assert.ok(summary(rows).includes('조회 불가'))
})
test('App settings measurement excludes bookmarks, last question and unrelated keys', () => {
  const values = new Map([
    ['opic-connections', 'secret'],
    ['opic-marks', '[3]'],
    ['opic-id', '4'],
    ['other', 'external'],
  ])
  const bytes = settingsBytes({ getItem: (key) => values.get(key) ?? null })
  assert.equal(bytes, new Blob(['opic-connections', 'secret']).size)
  assert.ok(!summary(storageRows(null, [], bytes)).includes('secret'))
})
