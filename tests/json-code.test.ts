import test from 'node:test'
import assert from 'node:assert/strict'
import { highlightJson } from '../src/ui/json-code.ts'

test('JSON highlighting formats values without changing numbers, keys, or escapes', () => {
  const html = highlightJson(String.raw`{"id":9007199254740993,"id":"<script>\n","ok":[true,null,{}]}`)
  assert.match(html, /^\{\n  <span class="json-key">&#34;id&#34;<\/span>: /)
  assert.match(html, /<span class="json-number">9007199254740993<\/span>/)
  assert.equal((html.match(/class="json-key">&#34;id&#34;/g) ?? []).length, 2)
  assert.ok(html.includes(String.raw`<span class="json-string">&#34;&#60;script&#62;\n&#34;</span>`))
  assert.match(html, /<span class="json-literal">true<\/span>,\n    <span class="json-literal">null<\/span>/)
  assert.doesNotMatch(html, /<script>/)
})

test('Incomplete and non-JSON responses remain escaped text', () => {
  assert.equal(highlightJson('{"error": "<img>'), '{&#34;error&#34;: &#34;&#60;img&#62;')
  assert.equal(highlightJson('server unavailable'), 'server unavailable')
})
