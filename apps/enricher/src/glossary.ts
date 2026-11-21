import { parseFragment } from './html.ts'
import { extractBlocks } from './translation.ts'

const WORD = /[A-Za-z][A-Za-z0-9]*(?:[-.][A-Za-z0-9]+)*/g

function properNouns(bodyHtml: string): Set<string> {
  const capitalized = new Set<string>()
  const lower = new Set<string>()
  const prose = extractBlocks(
    parseFragment(`<div>${bodyHtml}</div>`).body,
  ).filter(b => !/^h[1-6]$/.test(b.parent.localName))
  for (const { source } of prose) {
    for (const m of source.matchAll(WORD)) {
      const word = m[0]
      const before = source.slice(0, m.index).trimEnd()
      if (/^[a-z]/.test(word)) lower.add(word.toLowerCase())
      else if (before && !/[.!?:[(“"]$/.test(before) && /[a-z]/.test(word)) {
        capitalized.add(word)
      }
    }
  }
  return new Set([...capitalized].filter(w => !lower.has(w.toLowerCase())))
}

export function namesToKeep(title: string, bodyHtml: string): string[] {
  const known = properNouns(bodyHtml)
  const names = new Set<string>()
  let run: string[] = []
  const flush = () => {
    if (run.length) names.add(run.join(' '))
    run = []
  }
  for (const m of title.matchAll(/[A-Za-z][A-Za-z0-9-]*|[^A-Za-z]+/g)) {
    if (known.has(m[0])) run.push(m[0])
    else if (m[0] !== ' ') flush()
  }
  flush()
  return [...names]
}
