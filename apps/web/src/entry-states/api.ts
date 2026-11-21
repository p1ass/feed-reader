import type { EntryId } from '@feed-reader/shared/entries'
import {
  EntryState,
  type EntryStatePatch,
  MarkReadResult,
  type ReadEvent,
} from '@feed-reader/shared/entry-states'
import { type View, viewPath } from '@feed-reader/shared/views'
import { type Delivery, request } from '../ui/request.ts'

export const api = {
  setState: (id: EntryId, patch: EntryStatePatch) =>
    request(EntryState, `/entries/${id}/state`, { method: 'PUT', body: patch }),
  markEntriesRead: (ids: EntryId[], { delivery }: { delivery: Delivery }) =>
    request(MarkReadResult, '/entries/read', {
      method: 'POST',
      body: { ids },
      delivery,
    }),
  markRead: (view: View, olderThan: number) =>
    request(MarkReadResult, '/mark-read', {
      method: 'POST',
      body: { view: viewPath(view), older_than: olderThan },
    }),
  sendEvents: (events: ReadEvent[]) => {
    if (events.length === 0) return
    const body = new Blob([JSON.stringify(events)], {
      type: 'application/json',
    })
    if (!navigator.sendBeacon('/api/events', body)) {
      void fetch('/api/events', { method: 'POST', body, keepalive: true })
    }
  },
}
