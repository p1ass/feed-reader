import { XMLParser } from 'fast-xml-parser'

const arrayTags = new Set(['item', 'entry', 'link', 'author', 'outline'])

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
  isArray: name => arrayTags.has(name),
  stopNodes: ['*.entry.content', '*.entry.summary'],
})

export type XmlNode = Record<string, unknown>

export function parseXml(xml: string): XmlNode {
  return parser.parse(xml) as XmlNode
}

const xmlEntities: Record<string, string> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
}

export function decodeRawText(raw: string): string {
  return raw
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map(part =>
      part.startsWith('<![CDATA[')
        ? part.slice(9, -3)
        : part.replace(
            /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
            (match, name: string) => {
              if (name[0] !== '#') return xmlEntities[name] ?? match
              const code =
                name[1] === 'x' || name[1] === 'X'
                  ? Number.parseInt(name.slice(2), 16)
                  : Number.parseInt(name.slice(1), 10)
              return String.fromCodePoint(code)
            },
          ),
    )
    .join('')
}

export function isNode(value: unknown): value is XmlNode {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function asArray(value: unknown): unknown[] {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

export function textOf(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : value
  if (typeof first === 'string') return first.trim() || null
  if (typeof first === 'number') return String(first)
  if (isNode(first)) return textOf(first['#text'])
  return null
}

export function attr(node: unknown, name: string): string | null {
  return isNode(node) ? textOf(node[`@_${name}`]) : null
}
