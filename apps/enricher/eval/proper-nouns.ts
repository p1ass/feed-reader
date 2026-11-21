import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { namesToKeep } from '../src/glossary.ts'
import { parseFragment } from '../src/html.ts'
import { addsJapanese } from '../src/lang.ts'
import { createPlamo } from '../src/plamo.ts'
import {
  type Block,
  extractBlocks,
  isValidTranslation,
} from '../src/translation.ts'

type Case = {
  entry: number
  title?: boolean
  match?: string
  keep: string[]
  ok?: string[]
  bad: string[]
}
type Article = { title: string; feed: string; html: string; blocks: Block[] }
type Variant = (
  a: Article,
  source: string,
  isTitle: boolean,
  attempt: number,
) => string

const [dbPath, only] = process.argv.slice(2)
if (!dbPath) {
  console.error(
    'usage: node apps/enricher/eval/proper-nouns.ts <d1.sqlite> [variant,...]',
  )
  process.exit(1)
}
const db = new DatabaseSync(dbPath, { readOnly: true })
const plamo = createPlamo(process.env.LLAMA_URL ?? 'http://localhost:8765', 1)

const articles = new Map<number, Article>()
const article = (id: number): Article => {
  let a = articles.get(id)
  if (!a) {
    const row = db
      .prepare(
        'select e.title, f.title as feed, coalesce(e.fulltext_html, e.content_html) as html from entries e join feeds f on f.id = e.feed_id where e.id = ?',
      )
      .get(id) as { title: string; feed: string; html: string }
    a = {
      ...row,
      blocks: extractBlocks(parseFragment(`<div>${row.html}</div>`).body),
    }
    articles.set(id, a)
  }
  return a
}

const recent = (limit: number) =>
  db
    .prepare(
      "select id from entries where lang = 'en' order by published_at desc limit ?",
    )
    .all(limit)
    .map(r => Number(r.id))
const cases: Case[] =
  process.env.CASES === 'prose'
    ? recent(12).flatMap(entry =>
        article(entry)
          .blocks.filter(b => b.source.length > 60)
          .slice(0, 8)
          .map(b => ({ entry, match: b.source, keep: [], bad: [] })),
      )
    : process.env.CASES === 'titles'
      ? recent(68).map(entry => ({ entry, title: true, keep: [], bad: [] }))
      : JSON.parse(
          readFileSync(new URL('./proper-nouns.json', import.meta.url), 'utf8'),
        )

const audience = 'Translate for Japanese software engineers.'
const base = (a: Article) =>
  `Blog post "${a.title}" from ${a.feed}. ${audience}`
const titleless = (a: Article) =>
  `Title of a blog post from ${a.feed}. ${audience}`
const keep = (a: Article, source: string) => {
  const names = namesToKeep(source, a.html)
  return names.length
    ? ` Keep these names in English: ${names.join(', ')}.`
    : ''
}
const shippedTitle = (a: Article, source: string, attempt: number) =>
  (attempt === 0 ? base(a) : titleless(a)) + keep(a, source)

const variants: Record<string, Variant> = {
  before: a => base(a),
  shipped: (a, source, isTitle, attempt) =>
    isTitle ? shippedTitle(a, source, attempt) : base(a),
  bodyGlossary: (a, source, isTitle, attempt) =>
    isTitle ? shippedTitle(a, source, attempt) : base(a) + keep(a, source),
  bodyFirstParagraph: (a, source, isTitle, attempt) =>
    isTitle
      ? shippedTitle(a, source, attempt)
      : `${base(a)} It begins: ${a.blocks.find(b => b.source.length > 80)?.source.slice(0, 400) ?? ''}`,
}

const attempts = Number(process.env.ATTEMPTS ?? 2)
const chosen = only ? only.split(',') : Object.keys(variants)
const summary: Record<string, unknown>[] = []
const baseline: (string | null)[] = []
for (const name of chosen) {
  const variant = variants[name]
  if (!variant) throw new Error(`unknown variant ${name}`)
  const tally = { kept: 0, terms: 0, literal: 0, untranslated: 0, changed: 0 }
  for (const [i, c] of cases.entries()) {
    const a = article(c.entry)
    const block = c.title
      ? undefined
      : a.blocks.find(b => c.match && b.source.includes(c.match))
    if (!c.title && !block) throw new Error(`no block ${c.entry} ${c.match}`)
    const source = block ? block.source : a.title
    let output: string | null = null
    let context = ''
    for (let attempt = 0; attempt < attempts && output === null; attempt++) {
      context = variant(a, source, !!c.title, attempt)
      const out = await plamo.translate(source, context, attempt)
      const valid =
        out !== null &&
        (block ? isValidTranslation(block, out) : addsJapanese(source, out))
      if (valid) output = out
    }
    const text = output ?? ''
    const kept = c.keep.filter(
      t => text.includes(t) || (c.ok ?? []).some(o => text.includes(o)),
    )
    const literal = c.bad.filter(t => text.includes(t))
    tally.terms += c.keep.length
    tally.kept += kept.length
    tally.literal += literal.length
    if (output === null) tally.untranslated++
    if (name === chosen[0]) baseline[i] = output
    else if (baseline[i] !== output) tally.changed++
    console.log(
      JSON.stringify({
        variant: name,
        entry: c.entry,
        title: !!c.title,
        source: source.slice(0, 120),
        context: context.slice(-160),
        output,
        kept,
        literal,
      }),
    )
  }
  summary.push({ variant: name, cases: cases.length, ...tally })
}
console.table(summary)
