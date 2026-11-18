import type { CompleteRequest, LeasedEntry } from '@feed-reader/shared/enrich'
import type { WorkerApi } from './api.ts'
import { htmlToText, translateHtml } from './blocks.ts'
import { type FullTextOutcome, pickBody } from './fulltext.ts'
import { namesToKeep } from './glossary.ts'
import { addsJapanese, detectLang } from './lang.ts'
import type { Plamo } from './plamo.ts'

const DAY_MS = 24 * 60 * 60 * 1000

export type RunDeps = {
  api: WorkerApi
  fullText: (url: string) => Promise<FullTextOutcome>
  plamo: Plamo
  embed: (text: string) => Promise<number[]>
  now: () => number
}

export type RunConfig = {
  budgetMs: number
  leaseLimit: number
  articleConcurrency: number
  translateDays: number
  maxEntries: number
}

export type ArticleReport = {
  id: number
  lang: string
  fulltext: string
  translated: boolean
  blocks?: { total: number; translated: number }
  ms: { fetch: number; translate: number; embed: number; total: number }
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

async function enrichOne(
  deps: RunDeps,
  config: RunConfig,
  entry: LeasedEntry,
): Promise<ArticleReport> {
  const started = deps.now()
  const ms = { fetch: 0, translate: 0, embed: 0, total: 0 }
  const report: ArticleReport = {
    id: entry.id,
    lang: '?',
    fulltext: 'none',
    translated: false,
    ms,
  }
  try {
    const page: FullTextOutcome = entry.url
      ? await deps.fullText(entry.url)
      : { kind: 'skipped', reason: 'no url' }
    ms.fetch = deps.now() - started
    const { fulltextHtml, bodyHtml } = pickBody(page, entry.content_html)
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

    if (lang === 'en' && started - published <= config.translateDays * DAY_MS) {
      const t = deps.now()
      const audience = 'Translate for Japanese software engineers.'
      const context = `Blog post "${title}" from ${entry.feed_title}. ${audience}`
      const names = namesToKeep(title, bodyHtml)
      const keep = names.length
        ? ` Keep these names in English: ${names.join(', ')}.`
        : ''
      const [titleJa, body] = await Promise.all([
        // 文脈に同じタイトルがあるとモデルが英語のまま出力することがあるので、再試行では文脈から除外する
        translateTitle(deps.plamo, title, [
          context + keep,
          `Title of a blog post from ${entry.feed_title}. ${audience}${keep}`,
        ]),
        translateHtml(bodyHtml, (source, attempt) =>
          deps.plamo.translate(source, context, attempt),
        ),
      ])
      ms.translate = deps.now() - t
      result.title_ja = titleJa
      if (body.stats.translated > 0) result.content_ja_html = body.html
      report.translated = body.stats.translated > 0
      report.blocks = {
        total: body.stats.blocks,
        translated: body.stats.translated,
      }
    }

    const e = deps.now()
    result.embedding = await deps.embed(
      `${result.title_ja ?? title}\n${htmlToText(result.content_ja_html ?? bodyHtml)}`,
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

async function translateTitle(
  plamo: Plamo,
  title: string,
  contexts: string[],
): Promise<string | null> {
  if (!title) return null
  for (const [attempt, context] of contexts.entries()) {
    const out = await plamo.translate(title, context, attempt)
    if (out && addsJapanese(title, out)) return out
  }
  return null
}
