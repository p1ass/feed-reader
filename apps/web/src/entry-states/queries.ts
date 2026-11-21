import type { EntryId, EntrySummary } from '@feed-reader/shared/entries'
import type {
  EntryState,
  EntryStatePatch,
} from '@feed-reader/shared/entry-states'
import type { View } from '@feed-reader/shared/views'
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect } from 'react'
import { digestSessions } from '../digest/store.ts'
import { invalidateEntry, patchEntries } from '../entries/queries.ts'
import { patchSearchHits } from '../search/queries.ts'
import { decrementTreeUnread, treeQuery } from '../subscriptions/queries.ts'
import { notifyRetry } from '../ui/Notice.tsx'
import { queryClient } from '../ui/query-client.ts'
import type { Delivery } from '../ui/request.ts'
import { api } from './api.ts'
import { stateFailure } from './model.ts'

const MARK_READ_CHUNK = 200
const PASSED_FLUSH_MS = 500

function applyState(
  client: QueryClient,
  id: EntryId,
  state: Partial<EntryState>,
) {
  patchEntries(client, id, state)
  patchSearchHits(client, id, state)
  digestSessions.patchEntry(id, state)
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
      invalidateEntry(client, change.id)
      notifyRetry(stateFailure(change.patch), () => mutation.mutate(change))
    },
    onSettled: () => client.invalidateQueries({ queryKey: treeQuery.queryKey }),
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

const passed = new Set<EntryId>()
let flushTimer: ReturnType<typeof setTimeout> | undefined

function flushPassed(delivery: Delivery) {
  clearTimeout(flushTimer)
  const ids = [...passed]
  passed.clear()
  for (let i = 0; i < ids.length; i += MARK_READ_CHUNK) {
    const chunk = ids.slice(i, i + MARK_READ_CHUNK)
    api.markEntriesRead(chunk, { delivery }).then(
      () => queryClient.invalidateQueries({ queryKey: treeQuery.queryKey }),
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
  decrementTreeUnread(queryClient, entry.feed_id)
  clearTimeout(flushTimer)
  flushTimer = setTimeout(() => flushPassed('standard'), PASSED_FLUSH_MS)
}

const IDLE_AFTER_MS = 60_000
const TICK_MS = 1_000

let lastInputAt = Date.now()
const inputEvents = [
  'keydown',
  'pointerdown',
  'pointermove',
  'wheel',
  'touchstart',
  'scroll',
]
for (const type of inputEvents) {
  document.addEventListener(
    type,
    () => {
      lastInputAt = Date.now()
    },
    { capture: true, passive: true },
  )
}

function engaged(now: number) {
  return (
    document.visibilityState === 'visible' &&
    document.hasFocus() &&
    now - lastInputAt < IDLE_AFTER_MS
  )
}

export function useDwell(entryId: EntryId | null) {
  useEffect(() => {
    if (entryId === null) return
    let dwellMs = 0
    let tickAt = Date.now()
    const tick = () => {
      const now = Date.now()
      if (engaged(now)) dwellMs += Math.min(now - tickAt, TICK_MS * 2)
      tickAt = now
    }
    const flush = () => {
      tick()
      const value = Math.round(dwellMs)
      dwellMs = 0
      if (value > 0)
        api.sendEvents([{ kind: 'dwell_ms', entry_id: entryId, value }])
    }
    const timer = setInterval(tick, TICK_MS)
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [entryId])
}

export function trackOpen(entryId: EntryId) {
  api.sendEvents([{ kind: 'open', entry_id: entryId }])
}

export function trackClick(entryId: EntryId) {
  api.sendEvents([{ kind: 'click', entry_id: entryId }])
}
