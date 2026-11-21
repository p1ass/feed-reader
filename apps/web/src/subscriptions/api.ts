import {
  Discovery,
  type FeedId,
  FeedSettings,
  type FolderChoice,
  FolderConflict,
  type FolderId,
  FolderTree,
  SubscribeResult,
  UnsubscribeResult,
} from '@feed-reader/shared/subscriptions'
import * as z from 'zod/mini'
import { request } from '../ui/request.ts'

const RenameFolderResult = z.union([
  z.pipe(
    z.object({ id: z.number() }),
    z.transform(({ id }) => ({ kind: 'renamed' as const, id })),
  ),
  z.pipe(
    FolderConflict,
    z.transform(conflict => ({ kind: 'conflict' as const, conflict })),
  ),
])

const NoContent = z.unknown()

export const api = {
  tree: () => request(FolderTree, '/tree'),
  discover: (url: string) =>
    request(Discovery, '/subscriptions/discover', {
      method: 'POST',
      body: { url },
    }),
  subscribe: (url: string, folder: FolderChoice) =>
    request(SubscribeResult, '/feeds', {
      method: 'POST',
      body: { url, folder },
      accepts: 'any-status',
    }),
  feedSettings: (id: FeedId) => request(FeedSettings, `/feeds/${id}`),
  moveFeed: (id: FeedId, folder: FolderChoice) =>
    request(z.object({ folder_id: z.nullable(z.number()) }), `/feeds/${id}`, {
      method: 'PATCH',
      body: { folder },
    }),
  unsubscribe: (id: FeedId) =>
    request(UnsubscribeResult, `/feeds/${id}`, { method: 'DELETE' }),
  renameFolder: (id: FolderId, name: string) =>
    request(RenameFolderResult, `/folders/${id}`, {
      method: 'PATCH',
      body: { name },
      accepts: 'any-status',
    }),
  reorderFolders: async (ids: FolderId[]) => {
    await request(NoContent, '/folders/order', { method: 'PUT', body: { ids } })
  },
  deleteFolder: async (id: FolderId) => {
    await request(NoContent, `/folders/${id}`, { method: 'DELETE' })
  },
}
