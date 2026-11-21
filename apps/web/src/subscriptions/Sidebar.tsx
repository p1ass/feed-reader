import type { FeedNode, FolderTree } from '@feed-reader/shared/subscriptions'
import { type View, viewPath } from '@feed-reader/shared/views'
import { failureReason, HealthNotice } from '../monitoring/Health.tsx'
import type { Route } from '../route/navigation.ts'
import { SettingsButton } from '../settings/Settings.tsx'
import { useCollapsedFolders } from '../storage.ts'
import { FeedIcon } from '../ui/FeedIcon.tsx'
import { Link } from '../ui/Link.tsx'
import { AddFeedButton } from './Subscriptions.tsx'

function Count({ n }: { n: number }) {
  return n > 0 ? <span className="count">{n}</span> : null
}

export function Sidebar({
  tree,
  route,
  current,
  open,
  onClose,
}: {
  tree: FolderTree | undefined
  route: Route
  current: View
  open: boolean
  onClose: () => void
}) {
  const [collapsed, toggleFolder] = useCollapsedFolders()
  const item = (
    view: View,
    label: string,
    count: number,
    { feed, alert }: { feed?: FeedNode; alert?: string } = {},
  ) => {
    const active = viewPath(view) === viewPath(current)
    return (
      <Link
        to={{ ...route, view, entryId: null, original: false, q: '' }}
        className="nav-item"
        aria-current={active ? 'page' : undefined}
      >
        {feed && <FeedIcon feedId={feed.id} title={feed.title} />}
        <span className="nav-label">{label}</span>
        {alert && (
          <span
            className="feed-error"
            role="img"
            aria-label={alert}
            title={alert}
          />
        )}
        <Count n={count} />
      </Link>
    )
  }
  const feedItem = (feed: FeedNode) => (
    <li key={feed.id}>
      {item({ kind: 'feed', id: feed.id }, feed.title, feed.unread, {
        feed,
        alert:
          feed.health.kind === 'failing'
            ? failureReason(feed.health)
            : undefined,
      })}
    </li>
  )
  return (
    <nav className="sidebar" aria-label="フィード" inert={!open}>
      <header className="pane-header">
        <h1 className="brand">Feed Reader</h1>
        <button
          type="button"
          className="sidebar-toggle"
          onClick={onClose}
          aria-label="サイドバーを閉じる"
          title="サイドバーを閉じる ( [ )"
        >
          <SidebarGlyph />
        </button>
      </header>
      <div className="pane-scroll">
        <ul className="nav-list">
          <li>{item({ kind: 'all' }, 'すべて', tree?.unread ?? 0)}</li>
          <li>{item({ kind: 'starred' }, '保存済み', tree?.starred ?? 0)}</li>
          <li>{item({ kind: 'liked' }, 'いいね', tree?.liked ?? 0)}</li>
        </ul>
        {tree?.folders.map(folder => {
          const expanded = !collapsed.has(folder.id)
          const listId = `folder-${folder.id}-feeds`
          return (
            <section
              key={folder.id}
              className="folder"
              data-expanded={expanded}
            >
              <div className="folder-row">
                <button
                  type="button"
                  className="folder-toggle"
                  onClick={() => toggleFolder(folder.id)}
                  aria-expanded={expanded}
                  aria-controls={listId}
                  aria-label={`${folder.name}を${expanded ? '折りたたむ' : '展開する'}`}
                >
                  <span className="chevron" aria-hidden="true" />
                </button>
                {item(
                  { kind: 'folder', id: folder.id },
                  folder.name,
                  folder.unread,
                  {
                    alert:
                      !expanded &&
                      folder.feeds.some(f => f.health.kind === 'failing')
                        ? '不調なフィードがあります'
                        : undefined,
                  },
                )}
              </div>
              <div className="folder-body" id={listId} inert={!expanded}>
                <ul className="nav-list">{folder.feeds.map(feedItem)}</ul>
              </div>
            </section>
          )
        })}
        {tree && tree.unfiled.length > 0 && (
          <ul className="nav-list">{tree.unfiled.map(feedItem)}</ul>
        )}
      </div>
      <footer className="sidebar-footer">
        <HealthNotice tree={tree} route={route} />
        <AddFeedButton route={route} />
        <SettingsButton canReorderFolders={(tree?.folders.length ?? 0) > 1} />
      </footer>
    </nav>
  )
}

export function SidebarGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <rect
        x="2.5"
        y="3.5"
        width="15"
        height="13"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M8 3.5v13" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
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
      return (
        [
          ...(tree?.folders.flatMap(f => f.feeds) ?? []),
          ...(tree?.unfiled ?? []),
        ].find(f => f.id === view.id)?.title ?? ''
      )
  }
}
