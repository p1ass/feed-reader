import { z } from 'zod'
import { EntryId } from './index.ts'

export const EMBEDDING_DIMS = 256

export function truncateAndNormalize(v: number[]): number[] {
  const head = v.slice(0, EMBEDDING_DIMS)
  const norm = Math.hypot(...head)
  return head.map(x => x / norm)
}
export const ENRICH_LANGS = ['ja', 'en', 'other'] as const
export const EnrichLang = z.enum(ENRICH_LANGS)
export type EnrichLang = z.infer<typeof EnrichLang>

export const LeaseRequest = z.object({
  limit: z.number().int().min(1).max(50),
})
export type LeaseRequest = z.infer<typeof LeaseRequest>

export const LeasedEntry = z.object({
  id: EntryId,
  url: z.string().nullable(),
  title: z.string().nullable(),
  feed_title: z.string(),
  published_at: z.number().int().nullable(),
  content_html: z.string().nullable(),
})
export type LeasedEntry = z.infer<typeof LeasedEntry>

export const LeaseResponse = z.object({
  entries: LeasedEntry.array(),
  lease_until: z.number().int(),
})
export type LeaseResponse = z.infer<typeof LeaseResponse>

export const CompleteRequest = z.object({
  fulltext_html: z.string().nullish(),
  lang: EnrichLang,
  title_ja: z.string().nullish(),
  content_ja_html: z.string().nullish(),
  summary: z.string().max(120).nullish(),
  embedding: z.array(z.number()).length(EMBEDDING_DIMS),
})
export type CompleteRequest = z.infer<typeof CompleteRequest>

export const FailRequest = z.object({
  error: z.string().max(2000),
})
export type FailRequest = z.infer<typeof FailRequest>
