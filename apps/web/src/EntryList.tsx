import {
  displayTitle,
  type EntrySummary,
  type View,
} from '@feed-reader/shared/reader'
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { FeedIcon } from './FeedIcon.tsx'
import { Link } from './Link.tsx'
import { markPassedRead } from './queries.ts'
import type { Route } from './route.ts'
import { ViewActions } from './Subscriptions.tsx'
import { fullTime, relativeTime, useNow } from './time.ts'

const sortOrders = [
  ['newest', '新しい順'],
  ['oldest', '古い順'],
] as const

const markOnScrollKey = 'feed-reader:mark-read-on-scroll'

function useMarkOnScrollSetting() {
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem(markOnScrollKey) !== 'off'
    } catch {
      return true
    }
  })
  const toggle = () => {
    setEnabled(!enabled)
    try {
      localStorage.setItem(markOnScrollKey, enabled ? 'off' : 'on')
    } catch {}
  }
  return [enabled, toggle] as const
}

function useMarkReadOnScroll(
  list: RefObject<HTMLUListElement | null>,
  entries: EntrySummary[],
  enabled: boolean,
) {
  const byId = useRef(new Map<number, EntrySummary>())
  const seen = useRef(new Set<number>())
  useEffect(() => {
    byId.current = new Map(entries.map(e => [e.id, e]))
  }, [entries])
  const count = entries.length
  useEffect(() => {
    const root = list.current
    if (!root || !enabled || count === 0) return
    const observer = new IntersectionObserver(
      records => {
        for (const {
          target,
          isIntersecting,
          boundingClientRect,
          rootBounds,
        } of records) {
          const id = Number((target as HTMLElement).dataset.entryId)
          if (isIntersecting) seen.current.add(id)
          else if (
            seen.current.has(id) &&
            rootBounds &&
            boundingClientRect.bottom <= rootBounds.top
          ) {
            const entry = byId.current.get(id)
            if (entry) markPassedRead(entry)
          }
        }
      },
      { root },
    )
    for (const row of root.querySelectorAll('[data-entry-id]'))
      observer.observe(row)
    return () => observer.disconnect()
  }, [list, enabled, count])
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

function useReorderMotion(
  list: RefObject<HTMLUListElement | null>,
  order: string,
  enabled: boolean,
) {
  const tops = useRef(new Map<string, number>())
  useLayoutEffect(() => {
    const root = list.current
    if (!root || !order) return
    const previous = tops.current
    tops.current = new Map()
    for (const row of root.querySelectorAll<HTMLElement>('[data-entry-id]')) {
      const id = row.dataset.entryId ?? ''
      tops.current.set(id, row.offsetTop)
      if (!enabled || previous.size === 0 || reducedMotion.matches) continue
      const before = previous.get(id)
      if (before === undefined) {
        row.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: 220,
          easing: 'ease-out',
        })
      } else if (before !== row.offsetTop) {
        row.animate(
          [
            { translate: `0 ${before - row.offsetTop}px` },
            { translate: '0 0' },
          ],
          { duration: 320, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
        )
      }
    }
  }, [list, order, enabled])
}

export function EntryList({
  view,
  title,
  route,
  entries,
  search,
  searchStatus,
  status,
  hasNextPage,
  fetchNextPage,
  onMarkAllRead,
  onRefresh,
  sidebarToggle,
}: {
  sidebarToggle: ReactNode
  view: View
  title: string
  route: Route
  entries: (EntrySummary & { snippet_html?: string })[]
  search: ReactNode
  searchStatus: string | null
  status: 'pending' | 'error' | 'success'
  hasNextPage: boolean
  fetchNextPage: () => void
  onMarkAllRead: () => void
  onRefresh: () => void
}) {
  const now = useNow()
  const sentinel = useRef<HTMLLIElement>(null)
  const selected = useRef<HTMLAnchorElement>(null)
  const scroller = useRef<HTMLUListElement>(null)
  const [markOnScroll, toggleMarkOnScroll] = useMarkOnScrollSetting()
  const searching = searchStatus !== null
  useMarkReadOnScroll(scroller, entries, markOnScroll && !searching)
  useReorderMotion(scroller, entries.map(e => e.id).join(), searching)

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
        {sidebarToggle}
        <h2 className="pane-title">{title}</h2>
        {search}
        {searching ? (
          <p className="search-status" aria-live="polite">
            {searchStatus}
          </p>
        ) : (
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
            <fieldset className="segmented">
              <legend className="visually-hidden">並び順</legend>
              {sortOrders.map(([sort, label]) => (
                <Link
                  key={sort}
                  to={{ ...route, view, entryId: null, sort, original: false }}
                  aria-current={route.sort === sort ? 'true' : undefined}
                >
                  {label}
                </Link>
              ))}
            </fieldset>
            <button
              type="button"
              className="tool"
              aria-pressed={markOnScroll}
              onClick={toggleMarkOnScroll}
              title="スクロールで通り過ぎた記事を既読にする"
            >
              スクロールで既読
            </button>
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
            <ViewActions view={view} route={route} />
          </div>
        )}
      </header>
      <ul className="pane-scroll entries" ref={scroller}>
        {status === 'pending' && <li className="placeholder">読み込み中</li>}
        {status === 'error' && (
          <li className="placeholder">読み込めませんでした</li>
        )}
        {status === 'success' && entries.length === 0 && (
          <li className="placeholder">
            {searching ? '見つかりませんでした' : '記事はありません'}
          </li>
        )}
        {entries.map(entry => {
          const isSelected = entry.id === route.entryId
          return (
            <li key={entry.id} data-entry-id={entry.id}>
              <Link
                to={{ ...route, view, entryId: entry.id, original: false }}
                replace={route.entryId !== null}
                className="entry"
                aria-current={isSelected ? 'true' : undefined}
                ref={isSelected ? selected : undefined}
              >
                <span className="entry-meta">
                  <FeedIcon feedId={entry.feed_id} title={entry.feed_title} />
                  <span className="entry-feed">{entry.feed_title}</span>
                  {entry.starred && (
                    <span
                      className="star-mark"
                      role="img"
                      aria-label="保存済み"
                    >
                      ★
                    </span>
                  )}
                  {entry.liked && (
                    <span className="like-mark" role="img" aria-label="いいね">
                      ♥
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
                {entry.snippet_html && (
                  <span
                    className="entry-snippet"
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: the server escapes the snippet and adds only <mark>
                    dangerouslySetInnerHTML={{ __html: entry.snippet_html }}
                  />
                )}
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
