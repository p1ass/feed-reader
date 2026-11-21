import * as z from 'zod/mini'
import { EntryId } from './index.ts'
import { EntrySummary } from './reader.ts'

export const EditionRequest = z.object({
  ids: z.array(EntryId).check(z.minLength(1), z.maxLength(100)),
  size: z.int().check(z.minimum(1), z.maximum(20)),
  headlines: z.int().check(z.minimum(1), z.maximum(6)),
})
export type EditionRequest = z.infer<typeof EditionRequest>

export const StoryBasis = z.enum(['similar', 'recency'])
export type StoryBasis = z.infer<typeof StoryBasis>

export const EditionStory = z.extend(EntrySummary, {
  score: z.number().check(z.minimum(0), z.maximum(1)),
  basis: StoryBasis,
})
export type EditionStory = z.infer<typeof EditionStory>

export const Edition = z.object({
  stories: z.array(EditionStory),
  basis: z.enum(['signals', 'recency']),
  signals: z.int(),
})
export type Edition = z.infer<typeof Edition>
