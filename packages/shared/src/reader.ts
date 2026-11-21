import { z } from 'zod'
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

export const ViewParam = z.string().transform((s, ctx) => {
  const view = parseView(s)
  if (!view) {
    ctx.addIssue({ code: 'custom', message: `unknown view: ${s}` })
    return z.NEVER
  }
  return view
})

export const SortOrder = z.enum(['newest', 'oldest'])
export type SortOrder = z.infer<typeof SortOrder>

const cursorPrefix = { newest: 'n', oldest: 'o' } as const satisfies Record<
  SortOrder,
  string
>

export const Cursor = z
  .string()
  .regex(/^[no]-?\d+\.\d+$/)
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
    unread: z
      .enum(['0', '1'])
      .default('0')
      .transform(v => v === '1'),
    sort: SortOrder.default('newest'),
    cursor: Cursor.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine(q => !q.cursor || decodeCursor(q.cursor).sort === q.sort, {
    message: 'cursor belongs to the other sort order',
    path: ['cursor'],
  })
export type EntryListQuery = z.infer<typeof EntryListQuery>

export const NewEntryCountQuery = z.object({
  view: ViewParam,
  unread: z
    .enum(['0', '1'])
    .default('0')
    .transform(v => v === '1'),
  since: z.coerce.number().int(),
})

export const NewEntryCount = z.object({ count: z.number().int() })
export type NewEntryCount = z.infer<typeof NewEntryCount>

export const EntrySummary = z.object({
  id: EntryId,
  feed_id: FeedId,
  feed_title: z.string(),
  url: z.string().nullable(),
  title: z.string().nullable(),
  title_ja: z.string().nullable(),
  excerpt: z.string().nullable(),
  thumbnail_url: z.string().nullable(),
  sort_at: z.number().int(),
  read: z.boolean(),
  starred: z.boolean(),
  liked: z.boolean(),
})
export type EntrySummary = z.infer<typeof EntrySummary>

export const EntryPage = z.object({
  entries: z.array(EntrySummary),
  next: Cursor.nullable(),
  as_of: z.number().int(),
})
export type EntryPage = z.infer<typeof EntryPage>

export const EntryDetail = EntrySummary.extend({
  author: z.string().nullable(),
  site_url: z.string().nullable(),
  content_html: z.string().nullable(),
  fulltext_html: z.string().nullable(),
  content_ja_html: z.string().nullable(),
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
    read: z.boolean().optional(),
    starred: z.boolean().optional(),
    liked: z.boolean().optional(),
  })
  .refine(
    p =>
      p.read !== undefined || p.starred !== undefined || p.liked !== undefined,
    { message: 'read, starred or liked is required' },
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
  older_than: z.number().int(),
})
export type MarkReadRequest = z.input<typeof MarkReadRequest>

export const MarkEntriesReadRequest = z.object({
  ids: z.array(EntryId).min(1).max(200),
})
export type MarkEntriesReadRequest = z.infer<typeof MarkEntriesReadRequest>

export const MarkReadResult = z.object({ marked: z.number().int() })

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
    errorCount: z.number().int(),
    lastError: z.string().nullable(),
    lastSuccessAt: z.number().int().nullable(),
  }),
])
export type FeedHealth = z.infer<typeof FeedHealth>

export const FeedNode = z.object({
  id: FeedId,
  folder_id: FolderId.nullable(),
  title: z.string(),
  site_url: z.string().nullable(),
  unread: z.number().int(),
  health: FeedHealth,
})
export type FeedNode = z.infer<typeof FeedNode>

export const FolderNode = z.object({
  id: FolderId,
  name: z.string(),
  unread: z.number().int(),
  feeds: z.array(FeedNode),
})
export type FolderNode = z.infer<typeof FolderNode>

export const FolderTree = z.object({
  folders: z.array(FolderNode),
  unfiled: z.array(FeedNode),
  unread: z.number().int(),
  starred: z.number().int(),
  liked: z.number().int(),
})
export type FolderTree = z.infer<typeof FolderTree>

export const ReadEvent = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('open'), entry_id: EntryId }),
  z.object({
    kind: z.literal('dwell_ms'),
    entry_id: EntryId,
    value: z.number().int().positive(),
  }),
  z.object({ kind: z.literal('click'), entry_id: EntryId }),
])
export type ReadEvent = z.infer<typeof ReadEvent>

export const ReadEventBatch = z.array(ReadEvent).min(1).max(100)
