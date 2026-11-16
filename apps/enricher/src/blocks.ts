import { parseHTML } from 'linkedom'
import { addsJapanese } from './lang.ts'

const INLINE = new Set([
  'a',
  'abbr',
  'b',
  'bdi',
  'bdo',
  'br',
  'cite',
  'code',
  'del',
  'dfn',
  'em',
  'font',
  'i',
  'ins',
  'kbd',
  'mark',
  'q',
  's',
  'samp',
  'small',
  'span',
  'strong',
  'sub',
  'sup',
  'time',
  'u',
  'var',
  'wbr',
])
const MEDIA = new Set([
  'audio',
  'canvas',
  'embed',
  'iframe',
  'img',
  'math',
  'object',
  'picture',
  'svg',
  'video',
])
const SKIP = new Set([
  'button',
  'form',
  'noscript',
  'pre',
  'script',
  'select',
  'style',
  'template',
  'textarea',
])

export type Block = {
  element: Element
  source: string
  links: Element[]
  codes: string[]
  media: Element[]
}

export type Translate = (
  source: string,
  attempt: number,
) => Promise<string | null>

export type TranslationStats = {
  blocks: number
  translated: number
  keptEnglish: number
}

export function parseFragment(html: string) {
  const { document } = parseHTML(
    `<!doctype html><html><body>${html}</body></html>`,
  )
  return document
}

export function extractBlocks(root: Element): Block[] {
  const blocks: Block[] = []
  const visit = (el: Element): boolean => {
    const tag = el.localName
    if (SKIP.has(tag)) return true
    if (INLINE.has(tag) || MEDIA.has(tag)) return false
    let hasBlockChild = false
    for (const child of Array.from(el.children)) {
      if (visit(child)) hasBlockChild = true
    }
    if (!hasBlockChild && el !== root) {
      const block = serialize(el)
      if (/\p{L}/u.test(block.source.replace(/`[^`]*`/g, ''))) {
        blocks.push(block)
      }
    }
    return true
  }
  visit(root)
  return blocks
}

function serialize(element: Element): Block {
  const links: Element[] = []
  const codes: string[] = []
  const media: Element[] = []
  const walk = (node: Node): string => {
    if (node.nodeType === 3) return node.textContent ?? ''
    if (node.nodeType !== 1) return ''
    const el = node as Element
    const tag = el.localName
    if (MEDIA.has(tag)) {
      media.push(el)
      return ''
    }
    if (tag === 'br') return ' '
    if (tag === 'code') {
      const code = (el.textContent ?? '').replace(/`/g, "'")
      codes.push(code)
      return `\`${code}\``
    }
    const inner = Array.from(el.childNodes).map(walk).join('')
    if (tag === 'a' && el.getAttribute('href')) {
      links.push(el)
      return `[${inner.replace(/[[\]]/g, '')}](${links.length})`
    }
    return inner
  }
  const source = Array.from(element.childNodes)
    .map(walk)
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return { element, source, links, codes, media }
}

const TOKEN = /\[([^\]]*)\]\((\d+)\)|`([^`]*)`/g

export function isValidTranslation(block: Block, output: string): boolean {
  if (!addsJapanese(block.source, output)) return false
  const ids = [...output.matchAll(/\]\((\d+)\)/g)].map(m => Number(m[1]))
  const expectedIds = block.links.map((_, i) => i + 1)
  if (
    ids.length !== expectedIds.length ||
    [...ids].sort((a, b) => a - b).some((id, i) => id !== expectedIds[i])
  ) {
    return false
  }
  const codes = [...output.matchAll(/`([^`]*)`/g)].map(m => m[1])
  return (
    codes.length === block.codes.length &&
    [...codes].sort().every((c, i) => c === [...block.codes].sort()[i])
  )
}

export function applyTranslation(block: Block, output: string) {
  const doc = block.element.ownerDocument
  const build = (text: string): Node[] => {
    const nodes: Node[] = []
    let last = 0
    for (const m of text.matchAll(TOKEN)) {
      if (m.index > last)
        nodes.push(doc.createTextNode(text.slice(last, m.index)))
      if (m[2] !== undefined) {
        const anchor = block.links[Number(m[2]) - 1]?.cloneNode(
          false,
        ) as Element
        anchor.replaceChildren(...build(m[1] ?? ''))
        nodes.push(anchor)
      } else {
        const code = doc.createElement('code')
        code.textContent = m[3] ?? ''
        nodes.push(code)
      }
      last = m.index + m[0].length
    }
    if (last < text.length) nodes.push(doc.createTextNode(text.slice(last)))
    return nodes
  }
  block.element.replaceChildren(...block.media, ...build(output.trim()))
}

export async function translateBlocks(
  blocks: Block[],
  translate: Translate,
): Promise<TranslationStats> {
  const results = await Promise.all(
    blocks.map(async block => {
      for (let attempt = 0; attempt < 2; attempt++) {
        const output = await translate(block.source, attempt)
        if (output !== null && isValidTranslation(block, output)) {
          applyTranslation(block, output)
          return true
        }
      }
      return false
    }),
  )
  const translated = results.filter(Boolean).length
  return {
    blocks: blocks.length,
    translated,
    keptEnglish: blocks.length - translated,
  }
}

export async function translateHtml(
  html: string,
  translate: Translate,
): Promise<{ html: string; stats: TranslationStats }> {
  const document = parseFragment(`<div>${html}</div>`)
  const stats = await translateBlocks(extractBlocks(document.body), translate)
  return { html: document.body.firstElementChild?.innerHTML ?? '', stats }
}

export function htmlToText(html: string): string {
  const document = parseFragment(html)
  for (const el of Array.from(
    document.body.querySelectorAll('script, style, noscript, template'),
  )) {
    el.remove()
  }
  return (document.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}
