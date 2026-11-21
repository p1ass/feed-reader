import type { EntryId } from '@feed-reader/shared/entries'
import { dot } from '../embeddings/model.ts'
import { escapeHtml } from '../html.ts'

export const RESULT_LIMIT = 50
export const SIMILAR_LIMIT = 5
export const SEM_MIN = 0.35
export const DUPLICATE_MIN = 0.95
const RRF_K = 60
const SNIPPET_LENGTH = 120
const SNIPPET_LEAD = 30

export type Scored = { id: EntryId; score: number }

export function rankByCosine(
  query: Float32Array | readonly number[],
  candidates: { id: EntryId; vec: Float32Array }[],
): Scored[] {
  return candidates
    .map(c => ({ id: c.id, score: dot(c.vec, query) }))
    .filter(c => c.score >= SEM_MIN)
    .sort((a, b) => b.score - a.score)
}

export function fuseRankings<Id>(rankings: Id[][]): Id[] {
  const scores = new Map<Id, number>()
  for (const ranking of rankings) {
    ranking.forEach((id, rank) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (RRF_K + rank + 1))
    })
  }
  return [...scores].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}

export function searchTerms(q: string): string[] {
  return [...new Set(q.trim().split(/\s+/).filter(Boolean))]
}

function termPattern(terms: string[]) {
  const sorted = [...terms].sort((a, b) => b.length - a.length)
  return new RegExp(
    sorted.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    'giu',
  )
}

export function snippetHtml(text: string, terms: string[]): string {
  const pattern = terms.length > 0 ? termPattern(terms) : null
  const first = pattern ? text.search(pattern) : -1
  const start = first > SNIPPET_LEAD ? first - SNIPPET_LEAD : 0
  const end = Math.min(text.length, start + SNIPPET_LENGTH)
  const window = text.slice(start, end)
  let html = ''
  let last = 0
  for (const m of pattern ? window.matchAll(pattern) : []) {
    html += `${escapeHtml(window.slice(last, m.index))}<mark>${escapeHtml(m[0])}</mark>`
    last = m.index + m[0].length
  }
  html += escapeHtml(window.slice(last))
  return `${start > 0 ? '…' : ''}${html}${end < text.length ? '…' : ''}`
}
