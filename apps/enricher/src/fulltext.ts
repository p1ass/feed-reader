import { createHash } from 'node:crypto'
import { browserHeaders } from '@feed-reader/shared/browser-headers'
import { isOnlyDate, parseDate } from '@feed-reader/shared/dates'
import type { EntryId } from '@feed-reader/shared/entries'
import {
  type Figure,
  FigureId,
  MAX_FIGURE_BYTES,
} from '@feed-reader/shared/figures'
import {
  fetchRobots,
  isAllowed,
  productToken,
  type RobotsLookup,
} from '@feed-reader/shared/robots'
import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import { escapeHtml, htmlToText, parseFragment } from './html.ts'
import { type PdfBlock, readPdf } from './pdf.ts'

const TIMEOUT_MS = 20_000
const MAX_HTML_CHARS = 5_000_000
const MAX_PDF_BYTES = 30_000_000
const HOST_GAP_MS = 1_000
const MAX_TEASER_CHARS = 2_000
const MIN_SLUG_LETTERS = 8

export type FullTextOutcome =
  | {
      kind: 'extracted'
      html: string
      figures: Figure[]
      publishedAt: number | null
    }
  | { kind: 'skipped'; reason: string }

type Skipped = Extract<FullTextOutcome, { kind: 'skipped' }>
type Download =
  | { kind: 'html'; url: string; body: string }
  | { kind: 'pdf'; url: string; bytes: Uint8Array }
  | Skipped

export function createPageFetcher(
  userAgent: string,
  figureUrl: (id: FigureId) => string,
) {
  const token = productToken(userAgent)
  const robotsCache = new Map<string, Promise<RobotsLookup>>()
  const hostQueue = new Map<string, Promise<unknown>>()

  const robots = (origin: string) => {
    let hit = robotsCache.get(origin)
    if (!hit) {
      hit = fetchRobots(origin, userAgent, TIMEOUT_MS)
      robotsCache.set(origin, hit)
    }
    return hit
  }

  const get = (url: string) =>
    fetch(url, {
      headers: browserHeaders(userAgent, 'text/html,application/pdf,*/*;q=0.5'),
      redirect: 'follow',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

  const oneAtATime = <T>(host: string, task: () => Promise<T>): Promise<T> => {
    const previous = hostQueue.get(host) ?? Promise.resolve()
    const run = previous.then(task, task)
    hostQueue.set(
      host,
      run.then(
        () => sleep(HOST_GAP_MS),
        () => sleep(HOST_GAP_MS),
      ),
    )
    return run
  }

  async function download(rawUrl: string): Promise<Download> {
    if (!URL.canParse(rawUrl)) return { kind: 'skipped', reason: 'invalid url' }
    const url = new URL(rawUrl)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
      return { kind: 'skipped', reason: 'not http' }
    }
    return oneAtATime(url.host, async () => {
      const rules = await robots(url.origin)
      if (rules === 'unreachable') {
        return { kind: 'skipped', reason: 'robots.txt unreachable' }
      }
      if (!isAllowed(rules, token, url.pathname + url.search)) {
        return { kind: 'skipped', reason: 'robots.txt disallows' }
      }
      try {
        return await documentOf(await get(url.href), url.href)
      } catch (e) {
        return { kind: 'skipped', reason: messageOf(e) }
      }
    })
  }

  async function fromPdf(
    entryId: EntryId,
    pdf: Extract<Download, { kind: 'pdf' }>,
  ): Promise<FullTextOutcome> {
    try {
      const outcome = await readPdf(pdf.bytes)
      switch (outcome.kind) {
        case 'too-long':
          return { kind: 'skipped', reason: `pdf has ${outcome.pages} pages` }
        case 'read':
          return pdfArticle(entryId, pdf.url, outcome.blocks, figureUrl)
      }
    } catch (e) {
      return { kind: 'skipped', reason: `pdf: ${messageOf(e)}` }
    }
  }

  return async function fullText(entry: {
    id: EntryId
    url: string
  }): Promise<FullTextOutcome> {
    const page = await download(entry.url)
    switch (page.kind) {
      case 'skipped':
        return page
      case 'pdf':
        return fromPdf(entry.id, page)
      case 'html': {
        const html = extractArticle(page.body, page.url)
        if (!html) {
          return { kind: 'skipped', reason: 'readability found no article' }
        }
        const publishedAt = publishedAtIn(page.body)
        const article = {
          kind: 'extracted' as const,
          html,
          figures: [],
          publishedAt,
        }
        const pdfUrl = teasedPdf(html, page)
        if (!pdfUrl) return article
        const pdf = await download(pdfUrl)
        if (pdf.kind !== 'pdf') return article
        const full = await fromPdf(entry.id, pdf)
        return full.kind === 'extracted' &&
          htmlToText(full.html).length > htmlToText(html).length
          ? { ...full, publishedAt }
          : article
      }
    }
  }
}

async function documentOf(res: Response, requested: string): Promise<Download> {
  const type = res.headers.get('Content-Type') ?? ''
  const url = res.url || requested
  if (!res.ok) return { kind: 'skipped', reason: `http ${res.status}` }
  if (type.includes('html')) {
    const body = await res.text()
    return body.length > MAX_HTML_CHARS
      ? { kind: 'skipped', reason: 'page too large' }
      : { kind: 'html', url, body }
  }
  if (type.includes('application/pdf')) {
    if (Number(res.headers.get('Content-Length')) > MAX_PDF_BYTES) {
      await res.body?.cancel()
      return { kind: 'skipped', reason: 'pdf too large' }
    }
    return { kind: 'pdf', url, bytes: new Uint8Array(await res.arrayBuffer()) }
  }
  return { kind: 'skipped', reason: `content-type ${type}` }
}

function teasedPdf(
  articleHtml: string,
  page: { url: string; body: string },
): string | null {
  if (htmlToText(articleHtml).length >= MAX_TEASER_CHARS) return null
  // 本文の外には利用規約などの PDF もあるので、記事の URL の名前を含むものだけを本編とみなす
  const slug = lettersOf(new URL(page.url).pathname.match(/[^/]+(?=\/*$)/)?.[0])
  const named =
    slug.length < MIN_SLUG_LETTERS
      ? []
      : pdfLinks(page.body, page.url).filter(url =>
          lettersOf(new URL(url).pathname).includes(slug),
        )
  return only(pdfLinks(articleHtml, page.url)) ?? only(named)
}

function pdfLinks(html: string, pageUrl: string): string[] {
  const { host } = new URL(pageUrl)
  const urls = new Set<string>()
  for (const a of Array.from(parseFragment(html).querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href') ?? ''
    if (!URL.canParse(href, pageUrl)) continue
    const url = new URL(href, pageUrl)
    url.hash = ''
    if (url.host === host && /\.pdf$/i.test(url.pathname)) urls.add(url.href)
  }
  return [...urls]
}

function lettersOf(text = ''): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

function only<T>(items: T[]): T | null {
  const [first, ...others] = items
  return first !== undefined && others.length === 0 ? first : null
}

function pdfArticle(
  entryId: EntryId,
  pdfUrl: string,
  blocks: PdfBlock[],
  figureUrl: (id: FigureId) => string,
): FullTextOutcome {
  const figures: Figure[] = []
  const htmlOf = (block: PdfBlock): string => {
    switch (block.kind) {
      case 'heading':
        return `<h2>${escapeHtml(block.text)}</h2>`
      case 'paragraph':
        return `<p>${escapeHtml(block.text)}</p>`
      case 'figure': {
        const { webp, width, height } = block.figure
        if (webp.length > MAX_FIGURE_BYTES) return ''
        const id = figureId(entryId, webp)
        figures.push({ id, webp_base64: Buffer.from(webp).toString('base64') })
        return `<figure><img src="${escapeHtml(figureUrl(id))}" width="${width}" height="${height}" alt=""></figure>`
      }
    }
  }
  // 冒頭の見出しは題名と著者名で、記事のタイトルと重複する
  const body = blocks.slice(blocks.findIndex(b => b.kind !== 'heading'))
  if (!blocks.some(block => block.kind === 'paragraph')) {
    return { kind: 'skipped', reason: 'pdf has no text' }
  }
  // 言語の判定と抜粋は本文の先頭から決まるので、PDF へのリンクは末尾に置く
  const link = `<p><a href="${escapeHtml(pdfUrl)}">PDF</a></p>`
  const html = [...body.map(htmlOf), link].join('')
  return { kind: 'extracted', html, figures, publishedAt: null }
}

// 再加工で訳文だけが以前のまま残っても図を参照できるよう、ID は記事と画像から決める
function figureId(entryId: EntryId, webp: Uint8Array): FigureId {
  const hash = createHash('sha256').update(`${entryId}:`).update(webp)
  return FigureId.parse(hash.digest('hex').slice(0, 32))
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function extractArticle(html: string, pageUrl: string): string | null {
  const { document } = parseHTML(html)
  const article = new Readability(document as unknown as Document).parse()
  if (!article?.content) return null
  const { document: out } = parseHTML(
    `<!doctype html><html><body>${article.content}</body></html>`,
  )
  for (const [selector, attr] of [
    ['a[href]', 'href'],
    ['img[src]', 'src'],
    ['source[src]', 'src'],
    ['video[src]', 'src'],
  ] as const) {
    for (const el of Array.from(out.querySelectorAll(selector))) {
      try {
        el.setAttribute(
          attr,
          new URL(el.getAttribute(attr) ?? '', pageUrl).href,
        )
      } catch {}
    }
  }
  return out.body.innerHTML
}

function publishedAtIn(pageHtml: string): number | null {
  const { document } = parseHTML(pageHtml)
  const metadata = [
    document
      .querySelector('meta[property="article:published_time"]')
      ?.getAttribute('content'),
    pageHtml.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1],
  ]
  const times = Array.from(document.querySelectorAll('time')).flatMap(time => [
    time.getAttribute('datetime'),
    time.textContent,
  ])
  const labels = Array.from(document.querySelectorAll('body p, body span'))
    .map(element => element.textContent?.trim() ?? '')
    .filter(isOnlyDate)
  return (
    [...metadata, ...times, ...labels]
      .map(text => parseDate(text?.trim() ?? ''))
      .find(date => date !== null) ?? null
  )
}

export function pickBody(
  fulltext: FullTextOutcome,
  contentHtml: string | null,
): { fulltextHtml: string | null; figures: Figure[]; bodyHtml: string } {
  const feedHtml = contentHtml ?? ''
  if (
    fulltext.kind === 'extracted' &&
    htmlToText(fulltext.html).length > htmlToText(feedHtml).length
  ) {
    const { html, figures } = fulltext
    return { fulltextHtml: html, figures, bodyHtml: html }
  }
  return { fulltextHtml: null, figures: [], bodyHtml: feedHtml }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
