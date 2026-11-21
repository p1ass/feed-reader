import * as z from 'zod/mini'

export const FetchStatus = z.enum([
  'ok',
  'not-modified',
  'http-error',
  'network-error',
  'parse-error',
  'robots-disallowed',
])
export type FetchStatus = z.infer<typeof FetchStatus>

const failingStatuses = [
  'http-error',
  'network-error',
  'parse-error',
  'robots-disallowed',
] as const satisfies readonly FetchStatus[]
export const FailingStatus = z.enum(failingStatuses)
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
