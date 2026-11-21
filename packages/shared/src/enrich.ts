import * as z from 'zod/mini'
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
  limit: z.int().check(z.minimum(1), z.maximum(50)),
})
export type LeaseRequest = z.infer<typeof LeaseRequest>

export const LeasedEntry = z.object({
  id: EntryId,
  url: z.nullable(z.string()),
  title: z.nullable(z.string()),
  feed_title: z.string(),
  published_at: z.nullable(z.int()),
  content_html: z.nullable(z.string()),
})
export type LeasedEntry = z.infer<typeof LeasedEntry>

export const LeaseResponse = z.object({
  entries: z.array(LeasedEntry),
  lease_until: z.int(),
})
export type LeaseResponse = z.infer<typeof LeaseResponse>

export const CompleteRequest = z.object({
  fulltext_html: z.nullish(z.string()),
  lang: EnrichLang,
  title_ja: z.nullish(z.string()),
  content_ja_html: z.nullish(z.string()),
  summary: z.nullish(z.string().check(z.maxLength(120))),
  embedding: z.array(z.number()).check(z.length(EMBEDDING_DIMS)),
})
export type CompleteRequest = z.infer<typeof CompleteRequest>

export const FailRequest = z.object({
  error: z.string().check(z.maxLength(2000)),
})
export type FailRequest = z.infer<typeof FailRequest>
