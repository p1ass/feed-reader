import { parseDate } from '@feed-reader/shared/dates'
import { z } from 'zod'
import { escapeHtml, resolveHref } from '../html.ts'
import type { ParsedEntry, ParseResult } from './parse.ts'

const MAX_ENTRIES = 30
const MIN_ENTRIES = 3
const DATE_KEY = /date|publish/i

const Item = z.looseObject({
  title: z.string().trim().min(1),
  url: z.string(),
  description: z.string().nullish().catch(null),
})
const Titled = z.object({
  headline: z.string().nullish().catch(null),
  title: z.string().nullish().catch(null),
})

type DatedEntry = ParsedEntry & { publishedAt: number }

export function parseJsonPage(body: string, pageUrl: string): ParseResult {
  let json: unknown
  try {
    json = JSON.parse(body)
  } catch {
    return { ok: false, message: 'invalid JSON' }
  }
  const entries = arraysIn(json)
    .map(items => items.flatMap(item => entryOf(item, pageUrl) ?? []))
    .toSorted((a, b) => b.length - a.length)[0]
  if (!entries || entries.length < MIN_ENTRIES) {
    return { ok: false, message: 'no dated articles in JSON' }
  }
  const root = Titled.safeParse(json).data
  return {
    ok: true,
    feed: {
      title: root?.headline || root?.title || null,
      siteUrl: null,
      entries: entries
        .toSorted((a, b) => b.publishedAt - a.publishedAt)
        .slice(0, MAX_ENTRIES),
    },
  }
}

function arraysIn(value: unknown): unknown[][] {
  if (Array.isArray(value)) return [value, ...value.flatMap(arraysIn)]
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(arraysIn)
}

function entryOf(value: unknown, pageUrl: string): DatedEntry | null {
  const item = Item.safeParse(value).data
  if (!item) return null
  const url = resolveHref(item.url, pageUrl)
  const publishedAt = dateOf(item)
  if (!url || publishedAt === null) return null
  // 四半期ごとの資料のように同じ URL のまま更新される記事を、公開日が変わったときに新着として届ける
  const guid = `${url.href}#${new Date(publishedAt).toISOString().slice(0, 10)}`
  return {
    guid,
    url: url.href,
    title: item.title,
    author: null,
    publishedAt,
    contentHtml: item.description
      ? `<p>${escapeHtml(item.description)}</p>`
      : null,
  }
}

function dateOf(item: Record<string, unknown>): number | null {
  for (const [key, value] of Object.entries(item)) {
    if (!DATE_KEY.test(key)) continue
    const date =
      typeof value === 'string'
        ? parseDate(value)
        : typeof value === 'number'
          ? fromEpoch(value)
          : null
    if (date !== null) return date
  }
  return null
}

// 秒とミリ秒のどちらの表記もあり、2001 年以降のミリ秒は 1e12 を超える
function fromEpoch(value: number): number | null {
  const ms = value > 1e12 ? value : value * 1000
  return ms > 1e12 && ms < 1e13 ? ms : null
}
