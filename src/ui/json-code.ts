import { esc } from './ui.ts'

export function highlightJson(source: string) {
  try {
    JSON.parse(source)
  } catch {
    return esc(source)
  }
  // Format the tokens in place so escapes, duplicate keys, and large numbers stay intact.
  const tokens = source.match(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\]:,]/g) ?? []
  let depth = 0
  const newline = () => '\n' + '  '.repeat(Math.min(depth, 12))
  return tokens.map((token, index) => {
    const next = tokens[index + 1]
    switch (token) {
      case '{':
      case '[':
        depth++
        return token + (next === '}' || next === ']' ? '' : newline())
      case '}':
      case ']':
        depth--
        return (tokens[index - 1] === '{' || tokens[index - 1] === '[' ? '' : newline()) + token
      case ',':
        return ',' + newline()
      case ':':
        return ': '
      default: {
        const kind = token.startsWith('"') ? (next === ':' ? 'key' : 'string')
          : token === 'null' || token === 'true' || token === 'false' ? 'literal' : 'number'
        return `<span class="json-${kind}">${esc(token)}</span>`
      }
    }
  }).join('')
}
