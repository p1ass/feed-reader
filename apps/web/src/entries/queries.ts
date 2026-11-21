import type {
  Cursor,
  EntryDetail,
  EntryId,
  EntryPage,
  SortOrder,
} from '@feed-reader/shared/entries'
import type { EntryState } from '@feed-reader/shared/entry-states'
import { type ListScope, listScope, viewPath } from '@feed-reader/shared/views'
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect } from 'react'
import { type Route, showsList, viewOf } from '../route/model.ts'
import { api } from './api.ts'

const REFRESH_AFTER_HIDDEN_MS = 3 * 60_000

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

export const listQuery = (route: Route) => {
  const view = viewOf(route)
  return {
    ...entriesQuery(listScope(view, route.unread), route.sort),
    enabled: showsList(route, view) && route.q === '',
  }
}

export function fetchLatestEntries(scope: ListScope, limit: number) {
  return api.entries(scope, 'newest', null, limit)
}

export const entryQuery = (id: EntryId) =>
  queryOptions({
    queryKey: ['entry', id],
    queryFn: () => api.entry(id),
    staleTime: 5 * 60_000,
  })

export function patchEntries(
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
  client.setQueryData<EntryDetail>(
    ['entry', id],
    data => data && { ...data, ...state },
  )
}

export function invalidateEntry(client: QueryClient, id: EntryId) {
  void client.invalidateQueries({ queryKey: ['entries'] })
  void client.invalidateQueries({ queryKey: ['entry', id] })
}

export function useRefreshAfterAway(enabled: boolean) {
  const client = useQueryClient()
  useEffect(() => {
    if (!enabled) return
    let hiddenAt: number | null = null
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= REFRESH_AFTER_HIDDEN_MS)
        void client.invalidateQueries({ queryKey: ['entries'] })
      hiddenAt = null
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [client, enabled])
}
