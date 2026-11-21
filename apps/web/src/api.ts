import { FeedHealth } from '@feed-reader/shared/crawl'
import {
  type Cursor,
  EntryDetail,
  type EntryId,
  EntryPage,
  NewEntryCount,
  type SortOrder,
} from '@feed-reader/shared/entries'
import {
  EntryState,
  type EntryStatePatch,
  MarkReadResult,
  type ReadEvent,
} from '@feed-reader/shared/entry-states'
import {
  FrontPageArrangement,
  type FrontPageRequest,
} from '@feed-reader/shared/front-page'
import { AppStatus, RetryEnrichResult } from '@feed-reader/shared/monitoring'
import { SearchResult, SimilarEntries } from '@feed-reader/shared/search'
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
import { type ListScope, type View, viewPath } from '@feed-reader/shared/views'
import * as z from 'zod/mini'

async function request<T extends z.ZodMiniType>(
  schema: T,
  path: string,
  init?: RequestInit,
): Promise<z.infer<T>> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
  })
  if (!res.ok)
    throw new Error(`${init?.method ?? 'GET'} ${path}: ${res.status}`)
  return schema.parse(await res.json())
}

async function outcome<T extends z.ZodMiniType>(
  schema: T,
  path: string,
  init: RequestInit,
): Promise<z.infer<T>> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'content-type': 'application/json' },
  })
  const parsed = schema.safeParse(await res.json().catch(() => null))
  if (!parsed.success) throw new Error(`${init.method} ${path}: ${res.status}`)
  return parsed.data
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
})

export type Delivery = 'standard' | 'keepalive'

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

export const api = {
  tree: () => request(FolderTree, '/tree'),
  entries: (
    scope: ListScope,
    sort: SortOrder,
    cursor: Cursor | null,
    limit?: number,
  ) => {
    const params = new URLSearchParams({ view: viewPath(scope.view), sort })
    if (scope.unreadOnly) params.set('unread', '1')
    if (cursor) params.set('cursor', cursor)
    if (limit) params.set('limit', String(limit))
    return request(EntryPage, `/entries?${params}`)
  },
  newEntryCount: (scope: ListScope, since: number) => {
    const params = new URLSearchParams({
      view: viewPath(scope.view),
      since: String(since),
    })
    if (scope.unreadOnly) params.set('unread', '1')
    return request(NewEntryCount, `/entries/new-count?${params}`)
  },
  frontPage: (req: FrontPageRequest) =>
    request(FrontPageArrangement, '/front-page', json('POST', req)),
  entry: (id: EntryId) => request(EntryDetail, `/entries/${id}`),
  similar: (id: EntryId) => request(SimilarEntries, `/entries/${id}/similar`),
  search: (q: string, view: View) =>
    request(
      SearchResult,
      `/search?${new URLSearchParams({ q, view: viewPath(view) })}`,
    ),
  semanticSearch: (q: string, vec: number[], view: View) =>
    request(SearchResult, '/search/semantic', {
      method: 'POST',
      body: JSON.stringify({ q, vec, view: viewPath(view) }),
    }),
  setState: (id: EntryId, patch: EntryStatePatch) =>
    request(EntryState, `/entries/${id}/state`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),
  markEntriesRead: (ids: EntryId[], { delivery }: { delivery: Delivery }) =>
    request(MarkReadResult, '/entries/read', {
      method: 'POST',
      body: JSON.stringify({ ids }),
      keepalive: delivery === 'keepalive',
    }),
  markRead: (view: View, olderThan: number) =>
    request(MarkReadResult, '/mark-read', {
      method: 'POST',
      body: JSON.stringify({ view: viewPath(view), older_than: olderThan }),
    }),
  discover: (url: string) =>
    request(Discovery, '/subscriptions/discover', json('POST', { url })),
  subscribe: (url: string, folder: FolderChoice) =>
    outcome(SubscribeResult, '/feeds', json('POST', { url, folder })),
  feedSettings: (id: FeedId) => request(FeedSettings, `/feeds/${id}`),
  moveFeed: (id: FeedId, folder: FolderChoice) =>
    request(
      z.object({ folder_id: z.nullable(z.number()) }),
      `/feeds/${id}`,
      json('PATCH', { folder }),
    ),
  refetchFeed: (id: FeedId) =>
    request(FeedHealth, `/feeds/${id}/refetch`, { method: 'POST' }),
  status: () => request(AppStatus, '/status'),
  retryEnrich: () =>
    request(RetryEnrichResult, '/status/enrich/retry', { method: 'POST' }),
  unsubscribe: (id: FeedId) =>
    request(UnsubscribeResult, `/feeds/${id}`, { method: 'DELETE' }),
  renameFolder: (id: FolderId, name: string) =>
    outcome(RenameFolderResult, `/folders/${id}`, json('PATCH', { name })),
  reorderFolders: async (ids: FolderId[]) => {
    const res = await fetch('/api/folders/order', {
      ...json('PUT', { ids }),
      headers: { 'content-type': 'application/json' },
    })
    if (!res.ok) throw new Error(`PUT /folders/order: ${res.status}`)
  },
  deleteFolder: async (id: FolderId) => {
    const res = await fetch(`/api/folders/${id}`, { method: 'DELETE' })
    if (!res.ok) throw new Error(`DELETE /folders/${id}: ${res.status}`)
  },
}

export function sendEvents(events: ReadEvent[]) {
  if (events.length === 0) return
  const body = new Blob([JSON.stringify(events)], { type: 'application/json' })
  if (!navigator.sendBeacon('/api/events', body)) {
    void fetch('/api/events', { method: 'POST', body, keepalive: true })
  }
}
