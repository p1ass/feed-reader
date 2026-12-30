import type { CompleteRequest, LeasedEntry } from '@feed-reader/shared/enrich'
import { displayedBody, type EntryId } from '@feed-reader/shared/entries'
import type { WorkerApi } from './api.ts'
import { type FullTextOutcome, pickBody } from './fulltext.ts'
import { namesToKeep } from './glossary.ts'
import { htmlToText } from './html.ts'
import { detectLang } from './lang.ts'
import type { Plamo } from './plamo.ts'
import { type Translate, translateEntry } from './translation.ts'

const DAY_MS = 24 * 60 * 60 * 1000
const MIN_SUMMARY_SOURCE_CHARS = 200

export type RunDeps = {
  api: WorkerApi
  fullText: (entry: { id: EntryId; url: string }) => Promise<FullTextOutcome>
  plamo: Plamo
  sarashina: { translate: Translate }
  summarize: (title: string, text: string) => Promise<string | null>
  embed: (text: string) => Promise<number[]>
  now: () => number
}

export type RunConfig = {
  budgetMs: number
  leaseLimit: number
  articleConcurrency: number
  translateDays: number
  summaryDays: number
  maxEntries: number
}

export type ArticleReport = {
  id: number
  lang: string
  fulltext: string
  translated: boolean
  summarized: boolean
  blocks?: { total: number; translated: number }
  ms: {
    fetch: number
    translate: number
    summarize: number
    embed: number
    total: number
  }
  summaryError?: string
  error?: string
}

export async function run(
  deps: RunDeps,
  config: RunConfig,
  log: (r: ArticleReport) => void,
) {
  const deadline = deps.now() + config.budgetMs
  let processed = 0
  while (deps.now() < deadline && processed < config.maxEntries) {
    const limit = Math.min(config.leaseLimit, config.maxEntries - processed)
    const entries = await deps.api.lease(limit)
    if (entries.length === 0) return { processed, reason: 'drained' as const }
    processed += entries.length
    const queue = [...entries]
    await Promise.all(
      Array.from({ length: config.articleConcurrency }, async () => {
        for (let e = queue.shift(); e; e = queue.shift()) {
          if (deps.now() >= deadline) return
          log(await enrichOne(deps, config, e))
        }
      }),
    )
  }
  return {
    processed,
    reason:
      processed >= config.maxEntries
        ? ('max-entries' as const)
        : ('budget' as const),
  }
}

function isWorthTranslating(
  entry: LeasedEntry,
  now: number,
  config: RunConfig,
): boolean {
  switch (entry.feed_source) {
    case 'feed':
      return (
        entry.published_at === null ||
        now - entry.published_at <= config.translateDays * DAY_MS
      )
    // レポートの一覧は過去の分も読むために登録するので、公開日に関係なく翻訳する
    case 'page':
    case 'rendered-page':
      return true
  }
}

async function enrichOne(
  deps: RunDeps,
  config: RunConfig,
  entry: LeasedEntry,
): Promise<ArticleReport> {
  const started = deps.now()
  const ms = { fetch: 0, translate: 0, summarize: 0, embed: 0, total: 0 }
  const report: ArticleReport = {
    id: entry.id,
    lang: '?',
    fulltext: 'none',
    translated: false,
    summarized: false,
    ms,
  }
  try {
    const page: FullTextOutcome = entry.url
      ? await deps.fullText({ id: entry.id, url: entry.url })
      : { kind: 'skipped', reason: 'no url' }
    ms.fetch = deps.now() - started
    const { fulltextHtml, figures, bodyHtml } = pickBody(
      page,
      entry.content_html,
    )
    report.fulltext = fulltextHtml
      ? 'extracted'
      : page.kind === 'skipped'
        ? `feed (${page.reason})`
        : 'feed (shorter)'

    const title = entry.title ?? ''
    const lang = detectLang(`${title} ${htmlToText(bodyHtml).slice(0, 500)}`)
    report.lang = lang
    const published = entry.published_at ?? started
    const result: CompleteRequest = {
      fulltext_html: fulltextHtml,
      lang,
      embedding: [],
    }
    if (fulltextHtml !== null) result.figures = figures
    if (page.kind === 'extracted') result.published_at = page.publishedAt

    if (lang === 'en' && isWorthTranslating(entry, started, config)) {
      const t = deps.now()
      const { titleJa, body } = await translateEntry(
        { sarashina: deps.sarashina.translate, plamo: deps.plamo },
        {
          title,
          feedTitle: entry.feed_title,
          bodyHtml,
          namesToKeep: namesToKeep(title, bodyHtml),
        },
      )
      ms.translate = deps.now() - t
      result.title_ja = titleJa
      if (body.stats.translated > 0) result.content_ja_html = body.html
      report.translated = body.stats.translated > 0
      report.blocks = {
        total: body.stats.blocks,
        translated: body.stats.translated,
      }
    }

    const displayedText = htmlToText(
      displayedBody({
        content_ja_html: result.content_ja_html ?? null,
        fulltext_html: fulltextHtml,
        content_html: entry.content_html,
      }) ?? '',
    )
    if (
      started - published <= config.summaryDays * DAY_MS &&
      [...displayedText].length >= MIN_SUMMARY_SOURCE_CHARS
    ) {
      const s = deps.now()
      try {
        result.summary = await deps.summarize(
          result.title_ja ?? title,
          displayedText,
        )
        report.summarized = result.summary !== null
      } catch (e) {
        report.summaryError = e instanceof Error ? e.message : String(e)
      }
      ms.summarize = deps.now() - s
    }

    const e = deps.now()
    result.embedding = await deps.embed(
      `${result.title_ja ?? title}\n${displayedText}`,
    )
    ms.embed = deps.now() - e
    await deps.api.complete(entry.id, result)
  } catch (e) {
    report.error = e instanceof Error ? e.message : String(e)
    await deps.api.fail(entry.id, report.error).catch(() => {})
  }
  ms.total = deps.now() - started
  return report
}
