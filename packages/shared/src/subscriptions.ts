import * as z from 'zod/mini'
import { FeedId, FolderId } from './index.ts'

export const FolderName = z
  .string()
  .check(z.trim(), z.minLength(1), z.maxLength(100))

export const FolderChoice = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('existing'), id: FolderId }),
  z.object({ kind: z.literal('new'), name: FolderName }),
])
export type FolderChoice = z.infer<typeof FolderChoice>

export const FeedCandidate = z.object({
  url: z.string(),
  title: z.nullable(z.string()),
  subscribed: z.nullable(FeedId),
})
export type FeedCandidate = z.infer<typeof FeedCandidate>

const failures = [
  z.object({ kind: z.literal('invalid-url'), message: z.string() }),
  z.object({ kind: z.literal('blocked-by-robots'), url: z.string() }),
  z.object({
    kind: z.literal('fetch-error'),
    url: z.string(),
    message: z.string(),
  }),
  z.object({ kind: z.literal('not-found'), url: z.string() }),
] as const

export const DiscoverRequest = z.object({ url: z.string() })
export type DiscoverRequest = z.infer<typeof DiscoverRequest>

export const Discovery = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('feed'), feed: FeedCandidate }),
  z.object({
    kind: z.literal('candidates'),
    candidates: z.array(FeedCandidate).check(z.minLength(2)),
  }),
  ...failures,
])
export type Discovery = z.infer<typeof Discovery>
export type DiscoveryFailure = Exclude<
  Discovery,
  { kind: 'feed' | 'candidates' }
>

export const SubscribeRequest = z.object({
  url: z.string(),
  folder: FolderChoice,
})
export type SubscribeRequest = z.infer<typeof SubscribeRequest>

export const SubscribeResult = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('subscribed'), feed_id: FeedId }),
  z.object({
    kind: z.literal('duplicate'),
    feed_id: FeedId,
    title: z.string(),
  }),
  ...failures,
])
export type SubscribeResult = z.infer<typeof SubscribeResult>

export const FeedSettings = z.object({
  id: FeedId,
  title: z.string(),
  url: z.string(),
  folder_id: z.nullable(FolderId),
  entry_count: z.int(),
})
export type FeedSettings = z.infer<typeof FeedSettings>

export const MoveFeedRequest = z.object({ folder: FolderChoice })
export type MoveFeedRequest = z.infer<typeof MoveFeedRequest>

export const UnsubscribeResult = z.object({
  removed_entries: z.int(),
})
export type UnsubscribeResult = z.infer<typeof UnsubscribeResult>

export const RenameFolderRequest = z.object({ name: FolderName })
export type RenameFolderRequest = z.infer<typeof RenameFolderRequest>

export const ReorderFoldersRequest = z.object({ ids: z.array(FolderId) })
export type ReorderFoldersRequest = z.infer<typeof ReorderFoldersRequest>

export const FolderConflict = z.object({
  kind: z.enum(['name-taken', 'not-empty', 'folders-changed']),
})
export type FolderConflict = z.infer<typeof FolderConflict>
