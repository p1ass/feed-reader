import * as z from 'zod/mini'
import { FeedId } from './subscriptions.ts'
import { UnreadParam, ViewParam } from './views.ts'

export const EntryId = z.int().brand<'EntryId'>()
export type EntryId = z.infer<typeof EntryId>

export const SortOrder = z.enum(['newest', 'oldest'])
export type SortOrder = z.infer<typeof SortOrder>

const cursorPrefix = { newest: 'n', oldest: 'o' } as const satisfies Record<
  SortOrder,
  string
>

export const Cursor = z
  .string()
  .check(z.regex(/^[no]-?\d+\.\d+$/))
  .brand<'Cursor'>()
export type Cursor = z.infer<typeof Cursor>

export function encodeCursor(
  sort: SortOrder,
  sortAt: number,
  id: number,
): Cursor {
  return `${cursorPrefix[sort]}${sortAt}.${id}` as Cursor
}

export function decodeCursor(cursor: Cursor) {
  const [sortAt, id] = cursor.slice(1).split('.').map(Number)
  return {
    sort: cursor[0] === cursorPrefix.oldest ? 'oldest' : 'newest',
    sortAt: sortAt as number,
    id: id as number,
  } as const
}

export const EntryListQuery = z
  .object({
    view: ViewParam,
    unread: UnreadParam,
    sort: z._default(SortOrder, 'newest'),
    cursor: z.optional(Cursor),
    limit: z._default(
      z.pipe(z.coerce.number(), z.int().check(z.minimum(1), z.maximum(100))),
      50,
    ),
  })
  .check(
    z.refine(q => !q.cursor || decodeCursor(q.cursor).sort === q.sort, {
      message: 'cursor belongs to the other sort order',
      path: ['cursor'],
    }),
  )
export type EntryListQuery = z.infer<typeof EntryListQuery>

export const NewEntryCountQuery = z.object({
  view: ViewParam,
  unread: UnreadParam,
  since: z.pipe(z.coerce.number(), z.int()),
})

export const NewEntryCount = z.object({ count: z.int() })
export type NewEntryCount = z.infer<typeof NewEntryCount>

export const EntrySummary = z.object({
  id: EntryId,
  feed_id: FeedId,
  feed_title: z.string(),
  url: z.nullable(z.string()),
  title: z.nullable(z.string()),
  title_ja: z.nullable(z.string()),
  excerpt: z.nullable(z.string()),
  thumbnail_url: z.nullable(z.string()),
  sort_at: z.int(),
  read: z.boolean(),
  starred: z.boolean(),
  liked: z.boolean(),
})
export type EntrySummary = z.infer<typeof EntrySummary>

export const EntryPage = z.object({
  entries: z.array(EntrySummary),
  next: z.nullable(Cursor),
  as_of: z.int(),
})
export type EntryPage = z.infer<typeof EntryPage>

export const EntryDetail = z.extend(EntrySummary, {
  author: z.nullable(z.string()),
  site_url: z.nullable(z.string()),
  content_html: z.nullable(z.string()),
  fulltext_html: z.nullable(z.string()),
  content_ja_html: z.nullable(z.string()),
})
export type EntryDetail = z.infer<typeof EntryDetail>

export type EntryBodies = Pick<
  EntryDetail,
  'content_html' | 'fulltext_html' | 'content_ja_html'
>

export type Rendition = 'translated' | 'original'

export function hasTranslation(entry: EntryDetail) {
  return entry.title_ja !== null || entry.content_ja_html !== null
}

export function displayTitle(
  entry: Pick<EntrySummary, 'title' | 'title_ja'>,
  rendition: Rendition = 'translated',
) {
  return (
    (rendition === 'translated' ? entry.title_ja : null) ?? entry.title ?? ''
  )
}

export function displayedBody(
  entry: EntryBodies,
  rendition: Rendition = 'translated',
): string | null {
  return (
    (rendition === 'translated' ? entry.content_ja_html : null) ??
    entry.fulltext_html ??
    entry.content_html
  )
}
