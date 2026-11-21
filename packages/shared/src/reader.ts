import * as z from 'zod/mini'
import { EntryId, FeedId, FolderId } from './index.ts'

export type View =
  | { kind: 'all' }
  | { kind: 'starred' }
  | { kind: 'liked' }
  | { kind: 'folder'; id: FolderId }
  | { kind: 'feed'; id: FeedId }

const viewPattern = /^(all|starred|liked)$|^(folder|feed)\/(\d+)$/

export function parseView(path: string): View | null {
  const m = viewPattern.exec(path)
  if (!m) return null
  if (m[1] === 'all') return { kind: 'all' }
  if (m[1] === 'starred') return { kind: 'starred' }
  if (m[1] === 'liked') return { kind: 'liked' }
  const id = Number(m[3])
  if (!Number.isSafeInteger(id)) return null
  return m[2] === 'folder'
    ? { kind: 'folder', id: FolderId.parse(id) }
    : { kind: 'feed', id: FeedId.parse(id) }
}

export function viewPath(view: View): string {
  return view.kind === 'folder' || view.kind === 'feed'
    ? `${view.kind}/${view.id}`
    : view.kind
}

export const ViewParam = z.pipe(
  z.string(),
  z.transform((s, ctx) => {
    const view = parseView(s)
    if (!view) {
      ctx.issues.push({
        code: 'custom',
        message: `unknown view: ${s}`,
        input: s,
      })
      return z.NEVER
    }
    return view
  }),
)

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

const UnreadParam = z.pipe(
  z._default(z.enum(['0', '1']), '0'),
  z.transform(v => v === '1'),
)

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

export function displayBody(entry: EntryDetail, rendition: Rendition) {
  return (
    (rendition === 'translated' ? entry.content_ja_html : null) ??
    entry.fulltext_html ??
    entry.content_html ??
    ''
  )
}

export const EntryStatePatch = z
  .object({
    read: z.optional(z.boolean()),
    starred: z.optional(z.boolean()),
    liked: z.optional(z.boolean()),
  })
  .check(
    z.refine(
      p =>
        p.read !== undefined ||
        p.starred !== undefined ||
        p.liked !== undefined,
      { message: 'read, starred or liked is required' },
    ),
  )
export type EntryStatePatch = z.infer<typeof EntryStatePatch>

export const EntryState = z.object({
  read: z.boolean(),
  starred: z.boolean(),
  liked: z.boolean(),
})
export type EntryState = z.infer<typeof EntryState>

export const MarkReadRequest = z.object({
  view: ViewParam,
  older_than: z.int(),
})
export type MarkReadRequest = z.input<typeof MarkReadRequest>

export const MarkEntriesReadRequest = z.object({
  ids: z.array(EntryId).check(z.minLength(1), z.maxLength(200)),
})
export type MarkEntriesReadRequest = z.infer<typeof MarkEntriesReadRequest>

export const MarkReadResult = z.object({ marked: z.int() })

export const FailingStatus = z.enum([
  'http-error',
  'network-error',
  'parse-error',
  'robots-disallowed',
])
export type FailingStatus = z.infer<typeof FailingStatus>

export const FeedHealth = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ok') }),
  z.object({
    kind: z.literal('failing'),
    status: FailingStatus,
    errorCount: z.int(),
    lastError: z.nullable(z.string()),
    lastSuccessAt: z.nullable(z.int()),
  }),
])
export type FeedHealth = z.infer<typeof FeedHealth>

export const FeedNode = z.object({
  id: FeedId,
  folder_id: z.nullable(FolderId),
  title: z.string(),
  site_url: z.nullable(z.string()),
  unread: z.int(),
  health: FeedHealth,
})
export type FeedNode = z.infer<typeof FeedNode>

export const FolderNode = z.object({
  id: FolderId,
  name: z.string(),
  unread: z.int(),
  feeds: z.array(FeedNode),
})
export type FolderNode = z.infer<typeof FolderNode>

export const FolderTree = z.object({
  folders: z.array(FolderNode),
  unfiled: z.array(FeedNode),
  unread: z.int(),
  starred: z.int(),
  liked: z.int(),
})
export type FolderTree = z.infer<typeof FolderTree>

export const ReadEvent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open'), entry_id: EntryId }),
  z.object({
    kind: z.literal('dwell_ms'),
    entry_id: EntryId,
    value: z.int().check(z.positive()),
  }),
  z.object({ kind: z.literal('click'), entry_id: EntryId }),
])
export type ReadEvent = z.infer<typeof ReadEvent>

export const ReadEventBatch = z
  .array(ReadEvent)
  .check(z.minLength(1), z.maxLength(100))
