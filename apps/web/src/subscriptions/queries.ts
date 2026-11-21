import type { FeedHealth } from '@feed-reader/shared/crawl'
import type {
  FeedId,
  FeedNode,
  FolderTree,
} from '@feed-reader/shared/subscriptions'
import {
  type QueryClient,
  queryOptions,
  useQueryClient,
} from '@tanstack/react-query'
import { api } from './api.ts'

export const treeQuery = queryOptions({
  queryKey: ['tree'],
  queryFn: api.tree,
})

export const feedSettingsQuery = (id: FeedId) =>
  queryOptions({
    queryKey: ['feed-settings', id],
    queryFn: () => api.feedSettings(id),
    staleTime: 0,
  })

export function useInvalidateAll() {
  const client = useQueryClient()
  return () => {
    client.removeQueries({ queryKey: ['feed-settings'] })
    return client.invalidateQueries()
  }
}

function decrementUnread(tree: FolderTree, feedId: FeedId): FolderTree {
  const feed = <T extends { id: FeedId; unread: number }>(f: T) =>
    f.id === feedId ? { ...f, unread: Math.max(0, f.unread - 1) } : f
  return {
    ...tree,
    unread: Math.max(0, tree.unread - 1),
    unfiled: tree.unfiled.map(feed),
    folders: tree.folders.map(folder =>
      folder.feeds.some(f => f.id === feedId)
        ? {
            ...folder,
            unread: Math.max(0, folder.unread - 1),
            feeds: folder.feeds.map(feed),
          }
        : folder,
    ),
  }
}

export function decrementTreeUnread(client: QueryClient, feedId: FeedId) {
  client.setQueryData<FolderTree>(
    treeQuery.queryKey,
    tree => tree && decrementUnread(tree, feedId),
  )
}

function withHealth(tree: FolderTree, id: FeedId, health: FeedHealth) {
  const update = (feed: FeedNode) =>
    feed.id === id ? { ...feed, health } : feed
  return {
    ...tree,
    folders: tree.folders.map(folder => ({
      ...folder,
      feeds: folder.feeds.map(update),
    })),
    unfiled: tree.unfiled.map(update),
  }
}

export function setFeedHealth(
  client: QueryClient,
  id: FeedId,
  health: FeedHealth,
) {
  client.setQueryData<FolderTree>(
    treeQuery.queryKey,
    tree => tree && withHealth(tree, id, health),
  )
  void client.invalidateQueries({ queryKey: treeQuery.queryKey })
}
