import { z } from 'zod'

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

export const FolderId = z.number().int().brand<'FolderId'>()
export type FolderId = z.infer<typeof FolderId>
export const FeedId = z.number().int().brand<'FeedId'>()
export type FeedId = z.infer<typeof FeedId>
export const EntryId = z.number().int().brand<'EntryId'>()
export type EntryId = z.infer<typeof EntryId>

export const Folder = z.object({
  id: FolderId,
  name: z.string(),
  position: z.number().int(),
})
export type Folder = z.infer<typeof Folder>

export const Feed = z.object({
  id: FeedId,
  folder_id: FolderId.nullable(),
  url: z.string(),
  title: z.string(),
  site_url: z.string().nullable(),
  etag: z.string().nullable(),
  last_modified: z.string().nullable(),
  next_fetch_at: z.number().int(),
  interval_sec: z.number().int(),
  error_count: z.number().int(),
  last_error: z.string().nullable(),
  last_fetch_status: FetchStatus.nullable(),
  last_fetched_at: z.number().int().nullable(),
  created_at: z.number().int(),
})
export type Feed = z.infer<typeof Feed>

export const Entry = z.object({
  id: EntryId,
  feed_id: FeedId,
  guid: z.string(),
  url: z.string().nullable(),
  title: z.string().nullable(),
  author: z.string().nullable(),
  published_at: z.number().int().nullable(),
  content_html: z.string().nullable(),
  fulltext_html: z.string().nullable(),
  lang: z.string().nullable(),
  title_ja: z.string().nullable(),
  content_ja_html: z.string().nullable(),
  enrich_state: EnrichState,
  enrich_attempts: z.number().int(),
  lease_until: z.number().int().nullable(),
  enriched_at: z.number().int().nullable(),
  created_at: z.number().int(),
})
export type Entry = z.infer<typeof Entry>
