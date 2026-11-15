import {
  displayTitle,
  type EntrySummary,
  type View,
} from '@feed-reader/shared/reader'
import { useEffect, useRef } from 'react'
import { Link } from './Link.tsx'
import type { Route } from './route.ts'
import { fullTime, relativeTime, useNow } from './time.ts'

export function EntryList({
  view,
  title,
  route,
  entries,
  status,
  hasNextPage,
  fetchNextPage,
  onMarkAllRead,
  onRefresh,
}: {
  view: View
  title: string
  route: Route
  entries: EntrySummary[]
  status: 'pending' | 'error' | 'success'
  hasNextPage: boolean
  fetchNextPage: () => void
  onMarkAllRead: () => void
  onRefresh: () => void
}) {
  const now = useNow()
  const sentinel = useRef<HTMLLIElement>(null)
  const selected = useRef<HTMLAnchorElement>(null)

  useEffect(() => {
    const el = sentinel.current
    if (!el || !hasNextPage) return
    const observer = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && fetchNextPage(),
      { rootMargin: '400px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasNextPage, fetchNextPage])

  useEffect(() => {
    if (route.entryId !== null)
      selected.current?.scrollIntoView({ block: 'nearest' })
  }, [route.entryId])

  return (
    <section className="list" aria-label="記事一覧">
      <header className="pane-header">
        <Link
          to={{ ...route, view: null, entryId: null, original: false }}
          className="back"
          aria-label="フィード一覧に戻る"
        >
          ←
        </Link>
        <h2 className="pane-title">{title}</h2>
        <div className="toolbar">
          <Link
            to={{
              ...route,
              view,
              entryId: null,
              unread: !route.unread,
              original: false,
            }}
            className="tool"
            aria-current={route.unread ? 'true' : undefined}
            title="未読のみ表示"
          >
            未読のみ
          </Link>
          <button
            type="button"
            className="tool"
            onClick={onRefresh}
            title="更新"
          >
            更新
          </button>
          <button
            type="button"
            className="tool"
            onClick={onMarkAllRead}
            title="すべて既読 (Shift+A)"
          >
            すべて既読
          </button>
        </div>
      </header>
      <ul className="pane-scroll entries">
        {status === 'pending' && <li className="placeholder">読み込み中</li>}
        {status === 'error' && (
          <li className="placeholder">読み込めませんでした</li>
        )}
        {status === 'success' && entries.length === 0 && (
          <li className="placeholder">記事はありません</li>
        )}
        {entries.map(entry => {
          const isSelected = entry.id === route.entryId
          return (
            <li key={entry.id}>
              <Link
                to={{ ...route, view, entryId: entry.id, original: false }}
                replace={route.entryId !== null}
                className="entry"
                aria-current={isSelected ? 'true' : undefined}
                ref={isSelected ? selected : undefined}
              >
                <span className="entry-meta">
                  <span className="entry-feed">{entry.feed_title}</span>
                  {entry.starred && (
                    <span
                      className="star-mark"
                      role="img"
                      aria-label="スター付き"
                    >
                      ★
                    </span>
                  )}
                  <time
                    dateTime={new Date(entry.sort_at).toISOString()}
                    title={fullTime(entry.sort_at)}
                  >
                    {relativeTime(entry.sort_at, now)}
                  </time>
                </span>
                <span
                  className={entry.read ? 'entry-title' : 'entry-title unread'}
                >
                  {displayTitle(entry) || '(無題)'}
                </span>
              </Link>
            </li>
          )
        })}
        {hasNextPage && (
          <li ref={sentinel} className="placeholder">
            <button type="button" className="tool" onClick={fetchNextPage}>
              さらに読み込む
            </button>
          </li>
        )}
      </ul>
    </section>
  )
}
