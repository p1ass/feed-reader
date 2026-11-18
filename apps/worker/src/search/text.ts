const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (whole, name: string) => {
      if (name[0] !== '#') return entities[name.toLowerCase()] ?? whole
      const code =
        name[1] === 'x' || name[1] === 'X'
          ? Number.parseInt(name.slice(2), 16)
          : Number(name.slice(1))
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    },
  )
}

export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim()
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, ch => `&#${ch.codePointAt(0)};`)
}

export function searchTerms(q: string): string[] {
  return [...new Set(q.trim().split(/\s+/).filter(Boolean))]
}

const SNIPPET_LENGTH = 120
const LEAD = 30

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
  const start = first > LEAD ? first - LEAD : 0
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
