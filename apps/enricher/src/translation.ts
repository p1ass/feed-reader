import { parseFragment } from './html.ts'
import { addsJapanese } from './lang.ts'
import type { Plamo } from './plamo.ts'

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
const EMPHASIS = new Set(['b', 'em', 'i', 'strong'])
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
  parent: Element
  nodes: [ChildNode, ...ChildNode[]]
  source: string
  marks: Element[]
  codes: string[]
  media: Element[]
}

export type Translate = (source: string) => Promise<string | null>

export type TranslationStats = {
  blocks: number
  translated: number
  keptEnglish: number
}

export function extractBlocks(root: Element): Block[] {
  const blocks: Block[] = []
  const add = (parent: Element, [first, ...rest]: ChildNode[]) => {
    if (!first) return
    const block = serialize(parent, [first, ...rest])
    if (/\p{L}/u.test(block.source.replace(/`[^`]*`/g, ''))) {
      blocks.push(block)
    }
  }
  const visit = (el: Element) => {
    let run: ChildNode[] = []
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType !== 1 || isInline(child as Element)) {
        run.push(child)
        continue
      }
      add(el, run)
      run = []
      if (!SKIP.has((child as Element).localName)) visit(child as Element)
    }
    add(el, run)
  }
  visit(root)
  return blocks
}

const isInline = (el: Element) =>
  INLINE.has(el.localName) || MEDIA.has(el.localName)

function serialize(parent: Element, nodes: Block['nodes']): Block {
  const marks: Element[] = []
  const codes: string[] = []
  const media: Element[] = []
  const walk = (node: Node, inMark: boolean): string => {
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
    const isLink = tag === 'a' && !!el.getAttribute('href')
    const isEmphasis = EMPHASIS.has(tag) && !inMark
    const inner = Array.from(el.childNodes)
      .map(child => walk(child, inMark || isLink || isEmphasis))
      .join('')
    if (isLink || (isEmphasis && !/[[`]/.test(inner))) {
      marks.push(el)
      return `[${inner.replace(/[[\]]/g, '')}](${marks.length})`
    }
    return inner
  }
  const source = nodes
    .map(node => walk(node, false))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  return { parent, nodes, source, marks, codes, media }
}

const TOKEN = /\[([^\]]*)\]\((\d+)\)|`([^`]*)`/g

export function isValidTranslation(block: Block, output: string): boolean {
  if (!addsJapanese(block.source, output)) return false
  const ids = [...output.matchAll(/\]\((\d+)\)/g)].map(m => Number(m[1]))
  const unique = new Set(ids)
  if (
    unique.size !== ids.length ||
    ids.some(id => !block.marks[id - 1]) ||
    block.marks.some((mark, i) => mark.localName === 'a' && !unique.has(i + 1))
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
  const doc = block.parent.ownerDocument
  const build = (text: string): Node[] => {
    const nodes: Node[] = []
    let last = 0
    for (const m of text.matchAll(TOKEN)) {
      if (m.index > last)
        nodes.push(doc.createTextNode(text.slice(last, m.index)))
      if (m[2] !== undefined) {
        const mark = block.marks[Number(m[2]) - 1]?.cloneNode(false) as Element
        mark.replaceChildren(...build(m[1] ?? ''))
        nodes.push(mark)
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
  const marker = doc.createTextNode('')
  block.nodes[0].before(marker)
  for (const node of block.nodes) node.remove()
  marker.replaceWith(...block.media, ...build(output.trim()))
}

export async function translateBlocks(
  blocks: Block[],
  translators: Translate[],
): Promise<TranslationStats> {
  const results = await Promise.all(
    blocks.map(async block => {
      for (const translate of translators) {
        const output = await translate(block.source)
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
  translators: Translate[],
): Promise<{ html: string; stats: TranslationStats }> {
  const document = parseFragment(`<div>${html}</div>`)
  const stats = await translateBlocks(extractBlocks(document.body), translators)
  return { html: document.body.firstElementChild?.innerHTML ?? '', stats }
}

export type EntryToTranslate = {
  title: string
  feedTitle: string
  bodyHtml: string
  namesToKeep: string[]
}

export type TranslatedEntry = {
  titleJa: string | null
  body: { html: string; stats: TranslationStats }
}

const AUDIENCE = 'Translate for Japanese software engineers.'

export type Translators = { sarashina: Translate; plamo: Plamo }

export async function translateEntry(
  { sarashina, plamo }: Translators,
  entry: EntryToTranslate,
): Promise<TranslatedEntry> {
  const context = `Blog post "${entry.title}" from ${entry.feedTitle}. ${AUDIENCE}`
  const keep = entry.namesToKeep.length
    ? ` Keep these names in English: ${entry.namesToKeep.join(', ')}.`
    : ''
  const [titleJa, body] = await Promise.all([
    // 文脈に同じタイトルがあるとモデルが英語のまま出力することがあるので、再試行では文脈から除外する
    translateTitle(entry.title, [
      sarashina,
      source => plamo.translate(source, context + keep, 0),
      source =>
        plamo.translate(
          source,
          `Title of a blog post from ${entry.feedTitle}. ${AUDIENCE}${keep}`,
          1,
        ),
    ]),
    translateHtml(entry.bodyHtml, [
      sarashina,
      source => plamo.translate(source, context, 0),
      source => plamo.translate(source, context, 1),
    ]),
  ])
  return { titleJa, body }
}

async function translateTitle(
  title: string,
  translators: Translate[],
): Promise<string | null> {
  if (!title) return null
  for (const translate of translators) {
    const out = await translate(title)
    if (out && addsJapanese(title, out)) return out
  }
  return null
}
