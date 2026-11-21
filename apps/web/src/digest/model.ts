import { EntryId, EntrySummary } from '@feed-reader/shared/entries'
import {
  EntryState,
  type EntryStatePatch,
} from '@feed-reader/shared/entry-states'
import * as z from 'zod/mini'

const decisionKinds = ['skip', 'save', 'like'] as const
export type DecisionKind = (typeof decisionKinds)[number]

const Decision = z.object({
  id: EntryId,
  kind: z.enum(decisionKinds),
  prior: z.partial(EntryState),
})
export type Decision = z.infer<typeof Decision>

export const DigestSession = z.object({
  view: z.string(),
  size: z.int(),
  startedAt: z.int(),
  entries: z.array(EntrySummary),
  decisions: z.array(Decision),
  flipped: z.array(EntryId),
  page: z.int(),
})
export type DigestSession = z.infer<typeof DigestSession>

export type DigestLayout = 'deck' | 'front'

export const digestSizes = [15, 30, 50] as const

export type FrontLayout = { size: number; headlines: number }

export const frontLayouts = {
  wide: { size: 12, headlines: 4 },
  narrow: { size: 9, headlines: 3 },
} as const satisfies Record<string, FrontLayout>

const decisionPatch = {
  skip: { read: true },
  save: { starred: true, read: true },
  like: { liked: true, read: true },
} as const satisfies Record<DecisionKind, EntryStatePatch>

export function decide(entry: EntrySummary, kind: DecisionKind) {
  const patch: Partial<EntryState> = decisionPatch[kind]
  const prior: Partial<EntryState> = {}
  for (const key of ['read', 'starred', 'liked'] as const) {
    const next = patch[key]
    if (next !== undefined && entry[key] !== next) prior[key] = entry[key]
  }
  return { patch, decision: { id: entry.id, kind, prior } }
}

export function settledIds(session: DigestSession) {
  return new Set([...session.decisions.map(d => d.id), ...session.flipped])
}

export function isDone(session: DigestSession, entry: EntrySummary) {
  return entry.read || settledIds(session).has(entry.id)
}
