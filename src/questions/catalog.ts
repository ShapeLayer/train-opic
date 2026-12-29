import { bank } from './questions.ts'

const normalize = (text: string) => text.normalize('NFKC').toLowerCase().replaceAll('’', "'")
const index = bank.map((b) => normalize([b.en, b.ko, b.topic, b.type].join(' ')))
export const topics = [...new Set(bank.map((b) => b.topic))].sort((a, b) => a.localeCompare(b, 'ko'))
export const types = [...new Set(bank.map((b) => b.type))]
export const pageSize = 12

// Reuse the filtered list across navigation and recording UI changes.
export function catalog() {
  let key: string, result: { items: typeof bank; scope: Set<number> | null } | undefined
  return (
    topic: string,
    type: string,
    search: string,
    bookmarks: number[] | null,
    unanswered: Set<number> | null,
  ) => {
    const query = normalize(search).trim()
    const next = JSON.stringify([topic, type, query, bookmarks])
    if (key === next && unanswered === result?.scope) return result!.items
    const terms = query.split(/\s+/)
    const marked = bookmarks && new Set(bookmarks)
    const items = bank.filter(
      (b) =>
        (topic === '전체 주제' || topic === b.topic) &&
        (type === '전체 유형' || type === b.type) &&
        (!marked || marked.has(b.id)) &&
        (!unanswered || !unanswered.has(b.id)) &&
        terms.every((term) =>
          /^q?\d+$/.test(term) ? Number(term.replace('q', '')) === b.id + 1 : index[b.id].includes(term),
        ),
    )
    key = next
    result = { items, scope: unanswered }
    return items
  }
}
