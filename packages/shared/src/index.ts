import * as z from 'zod/mini'

export const enrichStates = ['pending', 'leased', 'done', 'failed'] as const
export const EnrichState = z.enum(enrichStates)
export type EnrichState = z.infer<typeof EnrichState>

export const fetchStatuses = [
  'ok',
  'not-modified',
  'http-error',
  'network-error',
  'parse-error',
  'robots-disallowed',
] as const
export const FetchStatus = z.enum(fetchStatuses)
export type FetchStatus = z.infer<typeof FetchStatus>

export const FolderId = z.int().brand<'FolderId'>()
export type FolderId = z.infer<typeof FolderId>
export const FeedId = z.int().brand<'FeedId'>()
export type FeedId = z.infer<typeof FeedId>
export const EntryId = z.int().brand<'EntryId'>()
export type EntryId = z.infer<typeof EntryId>

export const Folder = z.object({
  id: FolderId,
  name: z.string(),
  position: z.int(),
})
export type Folder = z.infer<typeof Folder>

export const Feed = z.object({
  id: FeedId,
  folder_id: z.nullable(FolderId),
  url: z.string(),
  title: z.string(),
  site_url: z.nullable(z.string()),
  etag: z.nullable(z.string()),
  last_modified: z.nullable(z.string()),
  next_fetch_at: z.int(),
  interval_sec: z.int(),
  error_count: z.int(),
  last_error: z.nullable(z.string()),
  last_fetch_status: z.nullable(FetchStatus),
  last_fetched_at: z.nullable(z.int()),
  created_at: z.int(),
})
export type Feed = z.infer<typeof Feed>

export const Entry = z.object({
  id: EntryId,
  feed_id: FeedId,
  guid: z.string(),
  url: z.nullable(z.string()),
  title: z.nullable(z.string()),
  author: z.nullable(z.string()),
  published_at: z.nullable(z.int()),
  content_html: z.nullable(z.string()),
  fulltext_html: z.nullable(z.string()),
  lang: z.nullable(z.string()),
  title_ja: z.nullable(z.string()),
  content_ja_html: z.nullable(z.string()),
  enrich_state: EnrichState,
  enrich_attempts: z.int(),
  lease_until: z.nullable(z.int()),
  enriched_at: z.nullable(z.int()),
  created_at: z.int(),
})
export type Entry = z.infer<typeof Entry>
