import type { EntryId, EntrySummary } from '@feed-reader/shared/entries'
import type { EntryState } from '@feed-reader/shared/entry-states'
import { useSyncExternalStore } from 'react'
import { useStoredState } from '../ui/stored-state.ts'
import {
  type DecisionKind,
  type DigestLayout,
  DigestSession,
  decide,
  digestSizes,
  settledIds,
} from './model.ts'

const storageKey = (view: string) => `feed-reader:digest:${view}`
const parsed = new Map<
  string,
  { raw: string | null; session: DigestSession | null }
>()
const listeners = new Set<() => void>()

function read(view: string) {
  try {
    return sessionStorage.getItem(storageKey(view))
  } catch {
    return null
  }
}

function load(view: string): DigestSession | null {
  const raw = read(view)
  const cached = parsed.get(view)
  if (cached && cached.raw === raw) return cached.session
  let session: DigestSession | null = null
  try {
    session = raw
      ? (DigestSession.safeParse(JSON.parse(raw)).data ?? null)
      : null
  } catch {}
  parsed.set(view, { raw, session })
  return session
}

function save(view: string, session: DigestSession | null) {
  const raw = session ? JSON.stringify(session) : null
  parsed.set(view, { raw, session })
  try {
    if (raw) sessionStorage.setItem(storageKey(view), raw)
    else sessionStorage.removeItem(storageKey(view))
  } catch {}
  for (const listener of listeners) listener()
}

function update(
  view: string,
  change: (session: DigestSession) => DigestSession,
) {
  const session = load(view)
  if (session) save(view, change(session))
}

export const digestSessions = {
  start(view: string, size: number, entries: EntrySummary[]) {
    save(view, {
      view,
      size,
      startedAt: Date.now(),
      entries,
      decisions: [],
      flipped: [],
      page: 0,
    })
  },
  decideNext(view: string, kind: DecisionKind) {
    const session = load(view)
    if (!session) return null
    const settled = settledIds(session)
    const entry = session.entries.find(e => !settled.has(e.id))
    if (!entry) return null
    const { patch, decision } = decide(entry, kind)
    save(view, { ...session, decisions: [...session.decisions, decision] })
    return { id: entry.id, patch }
  },
  undo(view: string) {
    const last = load(view)?.decisions.at(-1)
    update(view, s => ({ ...s, decisions: s.decisions.slice(0, -1) }))
    return last
  },
  flip(view: string, shown: EntryId[]) {
    update(view, s => ({
      ...s,
      flipped: [...new Set([...s.flipped, ...shown])],
      page: s.page + 1,
    }))
  },
  back(view: string) {
    update(view, s => ({ ...s, page: Math.max(0, s.page - 1) }))
  },
  patchEntry(id: EntryId, state: Partial<EntryState>) {
    for (const view of parsed.keys()) {
      const session = load(view)
      if (!session?.entries.some(e => e.id === id)) continue
      save(view, {
        ...session,
        entries: session.entries.map(e =>
          e.id === id ? { ...e, ...state } : e,
        ),
      })
    }
  },
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useDigestSession(view: string) {
  return useSyncExternalStore(subscribe, () => load(view))
}

export function useDigestLayout() {
  return useStoredState<DigestLayout>(
    'feed-reader:digest-layout',
    'deck',
    raw => (raw === 'front' ? 'front' : 'deck'),
    String,
  )
}

export function useDigestSize() {
  return useStoredState<number>(
    'feed-reader:digest-size',
    30,
    raw => digestSizes.find(n => String(n) === raw) ?? 30,
    String,
  )
}
