import { isOnlyDate, parseDate } from '@feed-reader/shared/dates'
import { parseHTML } from 'linkedom'
import { resolveHref } from '../html.ts'
import { parseJsonPage } from './json-page.ts'
import type { ParsedEntry, ParsedFeed, ParseResult } from './parse.ts'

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

export function parsePage(body: string, pageUrl: string): ParseResult {
  return /^\s*[[{]/.test(body)
    ? parseJsonPage(body, pageUrl)
    : parseHtmlPage(body, pageUrl)
}

export type RenderedHtml = { html: string; fragments: string[] }

// 受信した断片は一覧ごとに分かれているので、混ぜずに別々に解析して比べる
export function parseRenderedPage(
  { html, fragments }: RenderedHtml,
  pageUrl: string,
): ParseResult {
  const page = parsePage(html, pageUrl)
  const feeds = [page, ...fragments.map(f => parsePage(f, pageUrl))].flatMap(
    parsed => (parsed.ok ? [parsed.feed] : []),
  )
  const [best] = feeds.toSorted(
    (a, b) =>
      datesOf(b).length - datesOf(a).length ||
      Math.max(...datesOf(b)) - Math.max(...datesOf(a)),
  )
  if (!best) return page
  const title = textOf(parseHTML(html).document.querySelector('title')) || null
  return { ok: true, feed: { ...best, title } }
}

export function datesOf(feed: ParsedFeed): number[] {
  return feed.entries.flatMap(entry => entry.publishedAt ?? [])
}

function parseHtmlPage(html: string, pageUrl: string): ParseResult {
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

function dateIn(root: PageElement): number | null {
  const stamps = all(root, 'time').map(e => e.getAttribute('datetime') ?? '')
  return (
    [...stamps, ...ownTexts(root)].map(parseDate).find(at => at !== null) ??
    null
  )
}
