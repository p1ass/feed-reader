import type {
  Cursor,
  EntryDetail,
  EntryId,
  EntryPage,
  EntrySummary,
  SortOrder,
} from '@feed-reader/shared/entries'
import type {
  EntryState,
  EntryStatePatch,
} from '@feed-reader/shared/entry-states'
import type { SearchResult } from '@feed-reader/shared/search'
import type { FeedId, FolderTree } from '@feed-reader/shared/subscriptions'
import {
  type ListScope,
  listScope,
  type View,
  viewPath,
} from '@feed-reader/shared/views'
import {
  type InfiniteData,
  infiniteQueryOptions,
  keepPreviousData,
  QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import { api, type Delivery } from './api.ts'
import { digestSessions } from './digest/session.ts'
import { type Route, showsList } from './route/navigation.ts'
import { embedQuery } from './search/embedder.ts'
import { notifyRetry } from './ui/Notice.tsx'

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000 } },
})

export const treeQuery = queryOptions({
  queryKey: ['tree'],
  queryFn: api.tree,
})

export const entriesQuery = (scope: ListScope, sort: SortOrder) =>
  infiniteQueryOptions({
    queryKey: ['entries', viewPath(scope.view), scope.unreadOnly, sort],
    queryFn: ({ pageParam }) => api.entries(scope, sort, pageParam),
    initialPageParam: null as Cursor | null,
    getNextPageParam: page => page.next,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  })

export const newEntryCountQuery = (
  scope: ListScope,
  since: number | undefined,
) =>
  queryOptions({
    queryKey: ['new-entries', viewPath(scope.view), scope.unreadOnly, since],
    queryFn: () => api.newEntryCount(scope, since ?? 0),
    enabled: since !== undefined,
    initialData: { count: 0 },
    staleTime: 2 * 60_000,
    refetchInterval: 2 * 60_000,
    refetchOnWindowFocus: 'always',
  })

export function reloadFromFirstPage(
  client: QueryClient,
  scope: ListScope,
  sort: SortOrder,
) {
  const { queryKey } = entriesQuery(scope, sort)
  client.setQueryData(
    queryKey,
    data =>
      data && {
        pages: data.pages.slice(0, 1),
        pageParams: data.pageParams.slice(0, 1),
      },
  )
  return client.refetchQueries({ queryKey, exact: true })
}

const allView: View = { kind: 'all' }

export const listQuery = (route: Route) => {
  const view = route.view ?? allView
  return {
    ...entriesQuery(listScope(view, route.unread), route.sort),
    enabled: showsList(route, view) && route.q === '',
  }
}

export function prefetchStartup(route: Route) {
  void queryClient.prefetchQuery(treeQuery)
  const list = listQuery(route)
  if (list.enabled) void queryClient.prefetchInfiniteQuery(list)
}

export const entryQuery = (id: EntryId) =>
  queryOptions({
    queryKey: ['entry', id],
    queryFn: () => api.entry(id),
    staleTime: 5 * 60_000,
  })

export const similarQuery = (id: EntryId) =>
  queryOptions({
    queryKey: ['similar', id],
    queryFn: () => api.similar(id),
    staleTime: 5 * 60_000,
  })

export const keywordSearchQuery = (q: string, view: View) =>
  queryOptions({
    queryKey: ['search', 'keyword', viewPath(view), q],
    queryFn: () => api.search(q, view),
    enabled: q !== '',
    placeholderData: keepPreviousData,
  })

export const hybridSearchQuery = (q: string, view: View, ready: boolean) =>
  queryOptions({
    queryKey: ['search', 'hybrid', viewPath(view), q],
    queryFn: async () => api.semanticSearch(q, await embedQuery(q), view),
    enabled: q !== '' && ready,
    staleTime: 5 * 60_000,
  })

function applyState(
  client: QueryClient,
  id: EntryId,
  state: Partial<EntryState>,
) {
  client.setQueriesData<InfiniteData<EntryPage>>(
    { queryKey: ['entries'] },
    data =>
      data && {
        ...data,
        pages: data.pages.map(page => ({
          ...page,
          entries: page.entries.map(e =>
            e.id === id ? { ...e, ...state } : e,
          ),
        })),
      },
  )
  client.setQueriesData<SearchResult>(
    { queryKey: ['search'] },
    data =>
      data && {
        hits: data.hits.map(h => (h.id === id ? { ...h, ...state } : h)),
      },
  )
  client.setQueryData<EntryDetail>(
    ['entry', id],
    data => data && { ...data, ...state },
  )
  digestSessions.patchEntry(id, state)
}

type Flag = keyof EntryState

const failureMessages = {
  starred: { on: '保存できませんでした', off: '保存を取り消せませんでした' },
  liked: { on: 'いいねできませんでした', off: 'いいねを取り消せませんでした' },
  read: { on: '既読にできませんでした', off: '未読に戻せませんでした' },
} as const satisfies Record<Flag, { on: string; off: string }>

const failurePriority = ['starred', 'liked', 'read'] as const satisfies Flag[]

function stateFailure(patch: EntryStatePatch) {
  const flag = failurePriority.find(f => patch[f] !== undefined) ?? 'read'
  return failureMessages[flag][patch[flag] ? 'on' : 'off']
}

export function useSetEntryState() {
  const client = useQueryClient()
  const mutation = useMutation({
    scope: { id: 'entry-state' },
    mutationFn: ({ id, patch }: { id: EntryId; patch: EntryStatePatch }) =>
      api.setState(id, patch),
    onMutate: ({ id, patch }) => applyState(client, id, patch),
    onSuccess: (state, { id }) => applyState(client, id, state),
    onError: (_error, change) => {
      void client.invalidateQueries({ queryKey: ['entries'] })
      void client.invalidateQueries({ queryKey: ['entry', change.id] })
      notifyRetry(stateFailure(change.patch), () => mutation.mutate(change))
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['tree'] }),
  })
  return mutation
}

export function useMarkViewRead() {
  const client = useQueryClient()
  const mutation = useMutation({
    mutationFn: ({
      view,
      olderThan,
    }: {
      view: View
      olderThan: number | undefined
    }) => api.markRead(view, olderThan ?? Date.now()),
    onSuccess: () => client.invalidateQueries(),
    onError: (_error, request) =>
      notifyRetry('すべて既読にできませんでした', () =>
        mutation.mutate(request),
      ),
  })
  return mutation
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

const passed = new Set<EntryId>()
let flushTimer: ReturnType<typeof setTimeout> | undefined

function flushPassed(delivery: Delivery) {
  clearTimeout(flushTimer)
  const ids = [...passed]
  passed.clear()
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200)
    api.markEntriesRead(chunk, { delivery }).then(
      () => queryClient.invalidateQueries({ queryKey: ['tree'] }),
      () => {
        for (const id of chunk) passed.add(id)
        notifyRetry('既読にできませんでした', () => flushPassed('standard'))
      },
    )
  }
}

addEventListener('pagehide', () => flushPassed('keepalive'))

export function markPassedRead(entry: EntrySummary) {
  if (entry.read || passed.has(entry.id)) return
  passed.add(entry.id)
  applyState(queryClient, entry.id, { read: true })
  queryClient.setQueryData<FolderTree>(
    ['tree'],
    tree => tree && decrementUnread(tree, entry.feed_id),
  )
  clearTimeout(flushTimer)
  flushTimer = setTimeout(() => flushPassed('standard'), 500)
}
