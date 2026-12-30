import { parseHTML } from 'linkedom'
import { resolveHref } from '../html.ts'
import type { ParsedEntry, ParseResult } from './parse.ts'

const MAX_ENTRIES = 30
const MAX_CANDIDATES = 60
const MIN_ENTRIES = 3
const MIN_TITLE_LENGTH = 8
const DATED_WEIGHT = 3
const CHROME = 'nav, header, footer, aside, [role="navigation"]'
const HEADINGS = 'h1, h2, h3, h4, h5, h6'
const TITLES = '[class*="title"], [class*="Title"]'

type PageElement = {
  localName: string
  textContent: string | null
  parentElement: PageElement | null
  childNodes: Iterable<{ nodeType: number; textContent: string | null }>
  getAttribute(name: string): string | null
  closest(selector: string): PageElement | null
  querySelector(selector: string): PageElement | null
  querySelectorAll(selector: string): Iterable<PageElement>
}

type LinksByUrl = Map<string, PageElement[]>
type Card = { url: string; links: PageElement[]; root: PageElement }
type Article = { url: string; title: string; publishedAt: number | null }

export function parsePage(html: string, pageUrl: string): ParseResult {
  const document: Pick<PageElement, 'querySelector' | 'querySelectorAll'> =
    parseHTML(html).document
  const best = linkGroups(document.querySelectorAll('a[href]'), pageUrl)
    .map(group => articlesOf(cardsOf(group, pageUrl)))
    .filter(articles => articles.length >= MIN_ENTRIES)
    .toSorted((a, b) => weightOf(b) - weightOf(a))[0]
  if (!best) return { ok: false, message: 'no repeated article links' }
  return {
    ok: true,
    feed: {
      title: textOf(document.querySelector('title')) || null,
      siteUrl: pageUrl,
      entries: best.slice(0, MAX_ENTRIES).map(entryOf),
    },
  }
}

function entryOf(article: Article): ParsedEntry {
  return { guid: article.url, ...article, author: null, contentHtml: null }
}

function linkGroups(
  links: Iterable<PageElement>,
  pageUrl: string,
): LinksByUrl[] {
  const groups = new Map<string, LinksByUrl>()
  for (const link of links) {
    const url = articleUrl(link, pageUrl)
    if (url === null || link.closest(CHROME)) continue
    const position = positionOf(link, url)
    for (const key of [`${position} ${link.getAttribute('class')}`, position]) {
      const group: LinksByUrl = groups.get(key) ?? new Map()
      groups.set(key, group)
      group.set(url, [...(group.get(url) ?? []), link])
    }
  }
  return [...groups.values()].filter(group => group.size >= MIN_ENTRIES)
}

function articleUrl(link: PageElement, pageUrl: string): string | null {
  const url = resolveHref(link.getAttribute('href') ?? '', pageUrl)
  if (!url) return null
  url.hash = ''
  const page = new URL(pageUrl)
  const samePage = url.host === page.host && url.pathname === page.pathname
  return samePage || url.pathname === '/' ? null : url.href
}

function positionOf(link: PageElement, url: string): string {
  const tags = [/\.pdf$/i.test(new URL(url).pathname) ? 'pdf' : 'page']
  for (let at: PageElement | null = link; at; at = at.parentElement) {
    tags.push(at.localName)
  }
  return tags.join('<')
}

function cardsOf(group: LinksByUrl, pageUrl: string): Card[] {
  return [...group].slice(0, MAX_CANDIDATES).flatMap(([url, links]) =>
    links.map(link => ({
      url,
      links,
      root: cardAround(link, url, group, pageUrl),
    })),
  )
}

function cardAround(
  link: PageElement,
  url: string,
  group: LinksByUrl,
  pageUrl: string,
): PageElement {
  let card = link
  for (let at = link.parentElement; at; at = at.parentElement) {
    for (const other of at.querySelectorAll('a[href]')) {
      const target = articleUrl(other, pageUrl)
      if (target !== null && target !== url && group.has(target)) return card
    }
    card = at
  }
  return card
}

function articlesOf(cards: Card[]): Article[] {
  const shared = sharedTexts(cards)
  const articles = new Map<string, Article>()
  for (const { url, links, root } of cards) {
    const known = articles.get(url)
    articles.set(url, {
      url,
      title: known?.title || titleOf(links, root, shared),
      publishedAt: known?.publishedAt ?? dateIn(root),
    })
  }
  const byTitle = Map.groupBy(articles.values(), article => article.title)
  return [...byTitle.values()]
    .flatMap(([first]) => first ?? [])
    .filter(article => article.title.length >= MIN_TITLE_LENGTH)
}

function sharedTexts(cards: Card[]): Set<string> {
  const urls = new Map<string, Set<string>>()
  for (const { url, root } of cards) {
    for (const text of ownTexts(root)) {
      urls.set(text, (urls.get(text) ?? new Set()).add(url))
    }
  }
  return new Set([...urls].filter(([, on]) => on.size > 1).map(([t]) => t))
}

function titleOf(
  links: PageElement[],
  root: PageElement,
  shared: Set<string>,
): string {
  const usable = (texts: string[]) =>
    texts.filter(
      text =>
        text.length >= MIN_TITLE_LENGTH &&
        !shared.has(text) &&
        !isOnlyDate(text),
    )
  const titleWithin = (element: PageElement) =>
    usable(all(element, HEADINGS).map(textOf))[0] ??
    usable(innermost(all(element, TITLES)).map(textOf))[0] ??
    longest(usable(ownTexts(element)))
  return [...links, root].map(titleWithin).find(Boolean) ?? ''
}

function innermost(elements: PageElement[]): PageElement[] {
  return elements.filter(e => e.querySelector(TITLES) === null)
}

function all(root: PageElement, selector: string): PageElement[] {
  return [...root.querySelectorAll(selector)]
}

function longest(texts: string[]): string | undefined {
  return texts.toSorted((a, b) => b.length - a.length)[0]
}

const TEXT_NODE = 3

function ownTexts(root: PageElement): string[] {
  return [root, ...all(root, '*')]
    .filter(e => e.localName !== 'script' && e.localName !== 'style')
    .map(ownText)
    .filter(text => text !== '')
}

function ownText(element: PageElement): string {
  return squeeze(
    [...element.childNodes]
      .filter(node => node.nodeType === TEXT_NODE)
      .map(node => node.textContent ?? '')
      .join(''),
  )
}

function textOf(element: PageElement | null): string {
  return squeeze(element?.textContent ?? '')
}

function squeeze(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function weightOf(articles: Article[]): number {
  return articles.reduce(
    (sum, article) => sum + (article.publishedAt === null ? 1 : DATED_WEIGHT),
    0,
  )
}

function isOnlyDate(text: string): boolean {
  return DATES.some(
    ({ pattern }) =>
      pattern.test(text) && !/[\p{L}\p{N}]/u.test(text.replace(pattern, '')),
  )
}

function dateIn(root: PageElement): number | null {
  const stamps = all(root, 'time').map(e => e.getAttribute('datetime') ?? '')
  return (
    [...stamps, ...ownTexts(root)].map(parseDate).find(at => at !== null) ??
    null
  )
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ')
const MONTH = `(${MONTHS.join('|')})[a-z]*\\.?`

const DATES: readonly {
  pattern: RegExp
  read: (m: string[]) => [year: string, month: number, day: string]
}[] = [
  {
    pattern: /\b(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/,
    read: ([, y = '', m = '', d = '']) => [y, Number(m), d],
  },
  {
    pattern: /\b(\d{4})\s*([-/.])\s*(\d{1,2})\s*\2\s*(\d{1,2})(?!\d)/,
    read: ([, y = '', , m = '', d = '']) => [y, Number(m), d],
  },
  {
    pattern: new RegExp(`\\b${MONTH}\\s+(\\d{1,2}),?\\s+(\\d{4})`, 'i'),
    read: ([, m = '', d = '', y = '']) => [y, monthOf(m), d],
  },
  {
    pattern: new RegExp(`\\b(\\d{1,2})\\s+${MONTH}\\s+(\\d{4})`, 'i'),
    read: ([, d = '', m = '', y = '']) => [y, monthOf(m), d],
  },
]

function monthOf(name: string) {
  return MONTHS.indexOf(name.toLowerCase()) + 1
}

function parseDate(text: string): number | null {
  for (const { pattern, read } of DATES) {
    const match = text.match(pattern)
    if (!match) continue
    const [year, month, day] = read(match)
    return Date.UTC(Number(year), month - 1, Number(day))
  }
  return null
}
