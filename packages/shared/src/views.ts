import * as z from 'zod/mini'
import { FeedId, FolderId } from './subscriptions.ts'

export type View =
  | { kind: 'all' }
  | { kind: 'starred' }
  | { kind: 'liked' }
  | { kind: 'folder'; id: FolderId }
  | { kind: 'feed'; id: FeedId }

export type ListScope = { view: View; unreadOnly: boolean }

const unreadFilterApplies = {
  all: true,
  folder: true,
  feed: true,
  starred: false,
  liked: false,
} as const satisfies Record<View['kind'], boolean>

export function acceptsUnreadFilter(view: View): boolean {
  return unreadFilterApplies[view.kind]
}

export function listScope(view: View, unreadOnly: boolean): ListScope {
  return { view, unreadOnly: unreadOnly && acceptsUnreadFilter(view) }
}

const viewPattern = /^(all|starred|liked)$|^(folder|feed)\/(\d+)$/

export function parseView(path: string): View | null {
  const m = viewPattern.exec(path)
  if (!m) return null
  if (m[1] === 'all') return { kind: 'all' }
  if (m[1] === 'starred') return { kind: 'starred' }
  if (m[1] === 'liked') return { kind: 'liked' }
  const id = Number(m[3])
  if (!Number.isSafeInteger(id)) return null
  return m[2] === 'folder'
    ? { kind: 'folder', id: FolderId.parse(id) }
    : { kind: 'feed', id: FeedId.parse(id) }
}

export function viewPath(view: View): string {
  return view.kind === 'folder' || view.kind === 'feed'
    ? `${view.kind}/${view.id}`
    : view.kind
}

export const ViewParam = z.pipe(
  z.string(),
  z.transform((s, ctx) => {
    const view = parseView(s)
    if (!view) {
      ctx.issues.push({
        code: 'custom',
        message: `unknown view: ${s}`,
        input: s,
      })
      return z.NEVER
    }
    return view
  }),
)

export const UnreadParam = z.pipe(
  z._default(z.enum(['0', '1']), '0'),
  z.transform(v => v === '1'),
)
