import * as z from 'zod/mini'
import { EntryId } from './entries.ts'
import { ViewParam } from './views.ts'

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
