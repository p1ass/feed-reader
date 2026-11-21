import type {
  DiscoveryFailure,
  FeedNode,
  FolderChoice,
  FolderId,
  FolderTree,
} from '@feed-reader/shared/subscriptions'
import type { View } from '@feed-reader/shared/views'

export type FolderDraft = { pick: 'none' | 'new' | FolderId; name: string }

export function toChoice(draft: FolderDraft): FolderChoice | null {
  if (draft.pick === 'none') return { kind: 'none' }
  if (draft.pick !== 'new') return { kind: 'existing', id: draft.pick }
  const name = draft.name.trim()
  return name ? { kind: 'new', name } : null
}

export function failureMessage(failure: DiscoveryFailure) {
  switch (failure.kind) {
    case 'invalid-url':
      return failure.message
    case 'blocked-by-robots':
      return `${failure.url} は robots.txt で巡回が禁止されているため購読できません。`
    case 'fetch-error':
      return `${failure.url} を取得できませんでした (${failure.message})。`
    case 'not-found':
      return `${failure.url} にはフィードが見つかりませんでした。フィードの URL を直接入力してみてください。`
  }
}

export function allFeeds(tree: FolderTree | undefined): FeedNode[] {
  return [
    ...(tree?.folders.flatMap(f => f.feeds) ?? []),
    ...(tree?.unfiled ?? []),
  ]
}

export function viewTitle(view: View, tree: FolderTree | undefined) {
  switch (view.kind) {
    case 'all':
      return 'すべて'
    case 'starred':
      return '保存済み'
    case 'liked':
      return 'いいね'
    case 'folder':
      return tree?.folders.find(f => f.id === view.id)?.name ?? ''
    case 'feed':
      return allFeeds(tree).find(f => f.id === view.id)?.title ?? ''
  }
}
