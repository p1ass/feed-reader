import type { EntryId } from '@feed-reader/shared'
import {
  type Cursor,
  type EntryDetail,
  type EntryPage,
  type EntryState,
  type EntryStatePatch,
  type View,
  viewPath,
} from '@feed-reader/shared/reader'
import {
  type InfiniteData,
  infiniteQueryOptions,
  QueryClient,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import { api } from './api.ts'

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000 } },
})

export const treeQuery = queryOptions({
  queryKey: ['tree'],
  queryFn: api.tree,
})

export const entriesQuery = (view: View, unread: boolean) =>
  infiniteQueryOptions({
    queryKey: ['entries', viewPath(view), unread],
    queryFn: ({ pageParam }) => api.entries(view, unread, pageParam),
    initialPageParam: null as Cursor | null,
    getNextPageParam: page => page.next,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  })

export const entryQuery = (id: EntryId) =>
  queryOptions({
    queryKey: ['entry', id],
    queryFn: () => api.entry(id),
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
  client.setQueryData<EntryDetail>(
    ['entry', id],
    data => data && { ...data, ...state },
  )
}

export function useSetEntryState() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ id, patch }: { id: EntryId; patch: EntryStatePatch }) =>
      api.setState(id, patch),
    onMutate: ({ id, patch }) => applyState(client, id, patch),
    onSuccess: (state, { id }) => applyState(client, id, state),
    onError: (_error, { id }) => {
      void client.invalidateQueries({ queryKey: ['entries'] })
      void client.invalidateQueries({ queryKey: ['entry', id] })
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['tree'] }),
  })
}

export function useMarkViewRead() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ view, olderThan }: { view: View; olderThan: number }) =>
      api.markRead(view, olderThan),
    onSuccess: () => client.invalidateQueries(),
  })
}
