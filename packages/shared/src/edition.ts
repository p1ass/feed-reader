import { z } from 'zod'
import { EntryId } from './index.ts'
import { EntrySummary } from './reader.ts'

export const EditionRequest = z.object({
  ids: z.array(EntryId).min(1).max(100),
  size: z.number().int().min(1).max(20),
  headlines: z.number().int().min(1).max(6),
})
export type EditionRequest = z.infer<typeof EditionRequest>

export const StoryBasis = z.enum(['similar', 'recency'])
export type StoryBasis = z.infer<typeof StoryBasis>

export const EditionStory = EntrySummary.extend({
  score: z.number().min(0).max(1),
  basis: StoryBasis,
})
export type EditionStory = z.infer<typeof EditionStory>

export const Edition = z.object({
  stories: EditionStory.array(),
  basis: z.enum(['signals', 'recency']),
  signals: z.number().int(),
})
export type Edition = z.infer<typeof Edition>
