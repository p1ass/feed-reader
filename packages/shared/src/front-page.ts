import * as z from 'zod/mini'
import { EntryId, EntrySummary } from './entries.ts'

export const FrontPageRequest = z.object({
  ids: z.array(EntryId).check(z.minLength(1), z.maxLength(100)),
  size: z.int().check(z.minimum(1), z.maximum(20)),
  headlines: z.int().check(z.minimum(1), z.maximum(6)),
})
export type FrontPageRequest = z.infer<typeof FrontPageRequest>

export const StoryBasis = z.enum(['similar', 'recency'])
export type StoryBasis = z.infer<typeof StoryBasis>

export const ArrangedStory = z.extend(EntrySummary, {
  score: z.number().check(z.minimum(0), z.maximum(1)),
  basis: StoryBasis,
})
export type ArrangedStory = z.infer<typeof ArrangedStory>

export const FrontPageArrangement = z.object({
  stories: z.array(ArrangedStory),
  basis: z.enum(['signals', 'recency']),
  signals: z.int(),
})
export type FrontPageArrangement = z.infer<typeof FrontPageArrangement>
