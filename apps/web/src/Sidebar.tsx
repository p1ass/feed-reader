import {
  type FeedNode,
  type FolderTree,
  feedHasError,
  type View,
  viewPath,
} from '@feed-reader/shared/reader'
import { FeedIcon } from './FeedIcon.tsx'
import { Link } from './Link.tsx'
import type { Route } from './route.ts'
import { ThemeSwitch } from './Theme.tsx'

function Count({ n }: { n: number }) {
  return n > 0 ? <span className="count">{n}</span> : null
}

export function Sidebar({
  tree,
  route,
  current,
}: {
  tree: FolderTree | undefined
  route: Route
  current: View
}) {
  const item = (view: View, label: string, count: number, extra?: FeedNode) => {
    const active = viewPath(view) === viewPath(current)
    return (
      <Link
        to={{ ...route, view, entryId: null, original: false, q: '' }}
        className="nav-item"
        aria-current={active ? 'page' : undefined}
      >
        {extra && <FeedIcon feedId={extra.id} title={extra.title} />}
        <span className="nav-label">{label}</span>
        {extra && feedHasError(extra) && (
          <span
            className="feed-error"
            role="img"
            aria-label="取得エラー"
            title={`${extra.last_fetch_status}: ${extra.last_error ?? ''}`}
          />
        )}
        <Count n={count} />
      </Link>
    )
  }
  const feedItem = (feed: FeedNode) => (
    <li key={feed.id}>
      {item({ kind: 'feed', id: feed.id }, feed.title, feed.unread, feed)}
    </li>
  )
  return (
    <nav className="sidebar" aria-label="フィード">
      <header className="pane-header">
        <h1 className="brand">Feed Reader</h1>
      </header>
      <div className="pane-scroll">
        <ul className="nav-list">
          <li>{item({ kind: 'all' }, 'すべて', tree?.unread ?? 0)}</li>
          <li>{item({ kind: 'starred' }, 'スター付き', tree?.starred ?? 0)}</li>
        </ul>
        {tree?.folders.map(folder => (
          <details key={folder.id} className="folder" open>
            <summary>
              {item(
                { kind: 'folder', id: folder.id },
                folder.name,
                folder.unread,
              )}
            </summary>
            <ul className="nav-list">{folder.feeds.map(feedItem)}</ul>
          </details>
        ))}
        {tree && tree.unfiled.length > 0 && (
          <ul className="nav-list">{tree.unfiled.map(feedItem)}</ul>
        )}
      </div>
      <footer className="sidebar-footer">
        <ThemeSwitch />
      </footer>
    </nav>
  )
}

export function viewTitle(view: View, tree: FolderTree | undefined) {
  switch (view.kind) {
    case 'all':
      return 'すべて'
    case 'starred':
      return 'スター付き'
    case 'folder':
      return tree?.folders.find(f => f.id === view.id)?.name ?? ''
    case 'feed':
      return (
        [
          ...(tree?.folders.flatMap(f => f.feeds) ?? []),
          ...(tree?.unfiled ?? []),
        ].find(f => f.id === view.id)?.title ?? ''
      )
  }
}
