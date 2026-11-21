import { EntryId } from '@feed-reader/shared/entries'
import { isTrackingPixel } from '@feed-reader/shared/tracking'
import { z } from 'zod'
import { decodeEntities, htmlToText } from './search/text.ts'

export const PREVIEW_VERSION = 1
const EXCERPT_LENGTH = 160
export const BACKFILL_LIMIT = 500

export type Preview = { excerpt: string | null; thumbnail_url: string | null }

export function derivePreview(
  html: string | null,
  base: string | null,
): Preview {
  if (html === null) return { excerpt: null, thumbnail_url: null }
  return { excerpt: excerptOf(html), thumbnail_url: thumbnailOf(html, base) }
}

function excerptOf(html: string) {
  const text = htmlToText(html)
  if (text === '') return null
  const chars = [...text]
  if (chars.length <= EXCERPT_LENGTH) return text
  return `${chars.slice(0, EXCERPT_LENGTH).join('').trimEnd()}…`
}

const MIN_THUMBNAIL_PX = 100
const avatarHosts =
  /(^|\.)(gravatar\.com|avatars\.githubusercontent\.com|profile-image\.st-hatena\.com|favicon\.st-hatena\.com)$/

function isUndersized(value: string | null) {
  return (
    value !== null &&
    /^\d+(px)?$/.test(value.trim()) &&
    Number.parseInt(value, 10) < MIN_THUMBNAIL_PX
  )
}

const imgTag = /<img\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi
const attribute =
  /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g

function attributesOf(tag: string) {
  const attrs = new Map<string, string>()
  for (const m of tag.slice(4).matchAll(attribute)) {
    const name = (m[1] ?? '').toLowerCase()
    if (!attrs.has(name)) {
      attrs.set(name, decodeEntities(m[2] ?? m[3] ?? m[4] ?? ''))
    }
  }
  return attrs
}

function thumbnailOf(html: string, base: string | null) {
  for (const [tag] of html.matchAll(imgTag)) {
    const attrs = attributesOf(tag)
    const src = resolve(attrs.get('src')?.trim(), base)
    if (!src) continue
    const size = {
      width: attrs.get('width') ?? null,
      height: attrs.get('height') ?? null,
    }
    if (
      isTrackingPixel(size, src) ||
      isUndersized(size.width) ||
      isUndersized(size.height) ||
      avatarHosts.test(src.hostname)
    )
      continue
    return src.href
  }
  return null
}

function resolve(src: string | undefined, base: string | null) {
  if (!src) return null
  try {
    const url = base === null ? new URL(src) : new URL(src, base)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

const PendingRow = z.object({
  id: EntryId,
  body: z.string().nullable(),
  base: z.string().nullable(),
})

export async function backfillPreviews(db: D1Database, limit: number) {
  const { results } = await db
    .prepare(
      `SELECT e.id, coalesce(e.content_ja_html, e.fulltext_html, e.content_html) AS body, coalesce(e.url, f.site_url) AS base
FROM entries e JOIN feeds f ON f.id = e.feed_id
WHERE e.preview_version < ? ORDER BY e.id DESC LIMIT ?`,
    )
    .bind(PREVIEW_VERSION, limit)
    .all()
  const rows = PendingRow.array().parse(results)
  if (rows.length === 0) return { updated: 0, more: false }
  const written = await db.batch(
    rows.map(row => {
      const preview = derivePreview(row.body, row.base)
      return db
        .prepare(
          'UPDATE entries SET excerpt = ?, thumbnail_url = ?, preview_version = ? WHERE id = ? AND preview_version < ? RETURNING id',
        )
        .bind(
          preview.excerpt,
          preview.thumbnail_url,
          PREVIEW_VERSION,
          row.id,
          PREVIEW_VERSION,
        )
    }),
  )
  return {
    updated: written.filter(r => r.results.length === 1).length,
    more: rows.length === limit,
  }
}
