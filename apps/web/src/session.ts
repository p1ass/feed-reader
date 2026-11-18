import { EntryId } from '@feed-reader/shared'
import {
  EntryState,
  type EntryStatePatch,
  EntrySummary,
} from '@feed-reader/shared/reader'
import { useSyncExternalStore } from 'react'
import { z } from 'zod'

const decisionKinds = ['skip', 'save', 'like'] as const
export type DecisionKind = (typeof decisionKinds)[number]

const Decision = z.object({
  id: EntryId,
  kind: z.enum(decisionKinds),
  prior: EntryState.partial(),
})
export type Decision = z.infer<typeof Decision>

const Session = z.object({
  view: z.string(),
  size: z.number().int(),
  startedAt: z.number().int(),
  entries: EntrySummary.array(),
  decisions: Decision.array(),
  flipped: EntryId.array(),
  page: z.number().int(),
})
export type Session = z.infer<typeof Session>

const decisionPatch = {
  skip: { read: true },
  save: { starred: true, read: true },
  like: { liked: true, read: true },
} as const satisfies Record<DecisionKind, EntryStatePatch>

function decide(entry: EntrySummary, kind: DecisionKind) {
  const patch: Partial<EntryState> = decisionPatch[kind]
  const prior: Partial<EntryState> = {}
  for (const key of ['read', 'starred', 'liked'] as const) {
    const next = patch[key]
    if (next !== undefined && entry[key] !== next) prior[key] = entry[key]
  }
  return { patch, decision: { id: entry.id, kind, prior } }
}

export function settledIds(session: Session) {
  return new Set([...session.decisions.map(d => d.id), ...session.flipped])
}

export function isDone(session: Session, entry: EntrySummary) {
  return entry.read || settledIds(session).has(entry.id)
}

const storageKey = (view: string) => `feed-reader:edition:${view}`
const parsed = new Map<
  string,
  { raw: string | null; session: Session | null }
>()
const listeners = new Set<() => void>()

function read(view: string) {
  try {
    return sessionStorage.getItem(storageKey(view))
  } catch {
    return null
  }
}

function load(view: string): Session | null {
  const raw = read(view)
  const cached = parsed.get(view)
  if (cached && cached.raw === raw) return cached.session
  let session: Session | null = null
  try {
    session = raw ? (Session.safeParse(JSON.parse(raw)).data ?? null) : null
  } catch {}
  parsed.set(view, { raw, session })
  return session
}

function save(view: string, session: Session | null) {
  const raw = session ? JSON.stringify(session) : null
  parsed.set(view, { raw, session })
  try {
    if (raw) sessionStorage.setItem(storageKey(view), raw)
    else sessionStorage.removeItem(storageKey(view))
  } catch {}
  for (const listener of listeners) listener()
}

function update(view: string, change: (session: Session) => Session) {
  const session = load(view)
  if (session) save(view, change(session))
}

export const editionSessions = {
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

export function useEditionSession(view: string) {
  return useSyncExternalStore(subscribe, () => load(view))
}
