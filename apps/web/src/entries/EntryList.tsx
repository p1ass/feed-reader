import {
  displayTitle,
  type EntryId,
  type EntrySummary,
} from '@feed-reader/shared/entries'
import type { EntryStatePatch } from '@feed-reader/shared/entry-states'
import { acceptsUnreadFilter, type View } from '@feed-reader/shared/views'
import { useQueryClient } from '@tanstack/react-query'
import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from 'react'
import {
  markPassedRead,
  trackClick,
  useSetEntryState,
} from '../entry-states/queries.ts'
import type { Route } from '../route/model.ts'
import { navigate } from '../route/navigation.ts'
import { FeedIcon } from '../ui/FeedIcon.tsx'
import { type KeyMap, useKeys } from '../ui/keys.ts'
import { Link } from '../ui/Link.tsx'
import {
  clockTime,
  dayKey,
  dayLabel,
  fullTime,
  relativeTime,
  useNow,
} from '../ui/time.ts'
import { entryQuery } from './queries.ts'
import { SwipeRow } from './SwipeRow.tsx'
import { preloadSanitizer } from './sanitize.ts'
import { useMarkOnScroll } from './store.ts'

type ListEntry = EntrySummary & { snippet_html?: string }

function useMarkReadOnScroll(
  list: RefObject<HTMLElement | null>,
  entries: EntrySummary[],
  enabled: boolean,
) {
  const seen = useRef(new Set<number>())
  const markPassed = useEffectEvent((id: number) => {
    const entry = entries.find(e => e.id === id)
    if (entry) markPassedRead(entry)
  })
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
          )
            markPassed(id)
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
  list: RefObject<HTMLElement | null>,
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

type Group = { key: string; label: string; entries: ListEntry[] }

function groupByDay(entries: ListEntry[], now: number): Group[] {
  const groups: Group[] = []
  for (const entry of entries) {
    const key = dayKey(entry.sort_at)
    const last = groups.at(-1)
    if (last?.key === key) last.entries.push(entry)
    else
      groups.push({
        key,
        label: dayLabel(entry.sort_at, now),
        entries: [entry],
      })
  }
  return groups
}

function rowFor(root: HTMLElement | null, id: EntryId | null) {
  if (id === null) return null
  return (
    root?.querySelector<HTMLAnchorElement>(
      `[data-entry-id="${id}"] > .entry`,
    ) ?? null
  )
}

function rowIdOf(element: Element | null) {
  const row = element?.closest<HTMLElement>('[data-entry-id]')
  return row ? Number(row.dataset.entryId) : null
}

function EntryRow({
  entry,
  view,
  route,
  searching,
  now,
  onToggle,
  onPress,
}: {
  entry: ListEntry
  view: View
  route: Route
  searching: boolean
  now: number
  onToggle: (patch: EntryStatePatch) => void
  onPress: () => void
}) {
  return (
    <SwipeRow
      id={entry.id}
      starred={entry.starred}
      liked={entry.liked}
      onToggle={onToggle}
    >
      <Link
        to={{ ...route, view, entryId: entry.id, original: false }}
        className="entry"
        data-read={(entry.read && acceptsUnreadFilter(view)) || undefined}
        aria-current={entry.id === route.entryId ? 'true' : undefined}
        onPointerDown={onPress}
      >
        <FeedIcon feedId={entry.feed_id} title={entry.feed_title} />
        <span className="entry-title">{displayTitle(entry) || '(無題)'}</span>
        <span className="entry-sub">
          <span className="entry-feed">{entry.feed_title}</span>
          {entry.snippet_html ? (
            <span
              className="entry-excerpt"
              // biome-ignore lint/security/noDangerouslySetInnerHtml: the server escapes the snippet and adds only <mark>
              dangerouslySetInnerHTML={{ __html: entry.snippet_html }}
            />
          ) : (
            entry.excerpt && (
              <span className="entry-excerpt">{entry.excerpt}</span>
            )
          )}
        </span>
        <span className="entry-side">
          <time
            dateTime={new Date(entry.sort_at).toISOString()}
            title={fullTime(entry.sort_at)}
          >
            {searching
              ? relativeTime(entry.sort_at, now)
              : clockTime(entry.sort_at)}
          </time>
          {entry.starred && (
            <span className="star-mark" role="img" aria-label="保存済み">
              ★
            </span>
          )}
          {entry.liked && (
            <span className="like-mark" role="img" aria-label="いいね">
              ♥
            </span>
          )}
        </span>
      </Link>
    </SwipeRow>
  )
}

export function EntryList({
  view,
  route,
  entries,
  searching,
  status,
  hasNextPage,
  fetchNextPage,
  newCount,
  onShowNew,
  onRetry,
}: {
  view: View
  route: Route
  entries: ListEntry[]
  searching: boolean
  status: 'pending' | 'error' | 'success'
  hasNextPage: boolean
  fetchNextPage: () => void
  newCount: number
  onShowNew: () => Promise<unknown>
  onRetry: () => void
}) {
  const now = useNow()
  const client = useQueryClient()
  const sentinel = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const focusedId = useRef<number | null>(null)
  const shownId = useRef<EntryId | null>(route.entryId)
  const [markOnScroll] = useMarkOnScroll()
  const { mutate: setState } = useSetEntryState()
  useMarkReadOnScroll(scroller, entries, markOnScroll && !searching)
  useReorderMotion(scroller, entries.map(e => e.id).join(), searching)

  const sheetOpen = route.entryId !== null
  const openIndex = entries.findIndex(e => e.id === route.entryId)
  const nextId = entries[openIndex + 1]?.id
  const count = entries.length
  const loadMore = useEffectEvent(fetchNextPage)

  useEffect(() => {
    const el = sentinel.current
    if (!el || !hasNextPage || count === 0) return
    const observer = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && loadMore(),
      { root: scroller.current, rootMargin: '400px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasNextPage, count])

  useEffect(() => {
    if (openIndex >= 0 && nextId !== undefined)
      void client.prefetchQuery(entryQuery(nextId))
  }, [client, openIndex, nextId])

  useEffect(() => {
    if (openIndex >= 0 && count - openIndex <= 5 && hasNextPage) loadMore()
  }, [openIndex, count, hasNextPage])

  useEffect(() => {
    const root = scroller.current
    const previous = shownId.current
    shownId.current = route.entryId
    if (route.entryId !== null) {
      focusedId.current = route.entryId
      rowFor(root, route.entryId)?.scrollIntoView({ block: 'nearest' })
    } else if (previous !== null) {
      rowFor(root, previous)?.focus({ preventScroll: true })
    }
  }, [route.entryId])

  const focusedEntry = () => {
    const id = rowIdOf(document.activeElement) ?? focusedId.current
    return entries.find(e => e.id === id)
  }

  const moveFocus = (offset: number) => {
    const current = focusedEntry()
    const index = current ? entries.indexOf(current) + offset : 0
    const target = entries[Math.max(0, Math.min(entries.length - 1, index))]
    if (!target) return
    focusedId.current = target.id
    const row = rowFor(scroller.current, target.id)
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'nearest' })
    if (index >= entries.length - 5 && hasNextPage) fetchNextPage()
  }

  const prefetch = (id: EntryId) => {
    preloadSanitizer()
    void client.prefetchQuery(entryQuery(id))
  }

  const open = (entry: EntrySummary | undefined) => {
    if (entry) navigate({ ...route, view, entryId: entry.id, original: false })
  }

  const withFocused = (act: (entry: EntrySummary) => void) => {
    const entry = focusedEntry()
    if (entry) act(entry)
  }

  const listKeys: KeyMap = {
    j: () => moveFocus(1),
    k: () => moveFocus(-1),
    o: () => open(focusedEntry()),
    enter: () => open(focusedEntry()),
    s: () =>
      withFocused(e => setState({ id: e.id, patch: { starred: !e.starred } })),
    l: () =>
      withFocused(e => setState({ id: e.id, patch: { liked: !e.liked } })),
    m: () => withFocused(e => setState({ id: e.id, patch: { read: !e.read } })),
    v: () =>
      withFocused(e => {
        if (!e.url) return
        trackClick(e.id)
        window.open(e.url, '_blank', 'noopener,noreferrer')
      }),
  }
  useKeys(sheetOpen ? {} : listKeys)

  const showNew = async () => {
    focusedId.current = null
    if (scroller.current) scroller.current.scrollTop = 0
    await onShowNew()
    requestAnimationFrame(() =>
      scroller.current
        ?.querySelector<HTMLElement>('[data-entry-id] > .entry')
        ?.focus({ preventScroll: true }),
    )
  }

  const groups = searching
    ? [{ key: 'search', label: '', entries }]
    : groupByDay(entries, now)

  return (
    <div className="list-scroll" ref={scroller}>
      <div className="list-column">
        {newCount > 0 && (
          <div className="new-entries">
            <button
              type="button"
              className="tool new-entries-button"
              onClick={showNew}
            >
              新着 {newCount} 件
            </button>
          </div>
        )}
        {status === 'pending' && <p className="placeholder">読み込み中</p>}
        {status === 'error' && (
          <div className="placeholder">
            <p>読み込めませんでした</p>
            <button type="button" className="tool" onClick={onRetry}>
              再試行
            </button>
          </div>
        )}
        {status === 'success' && entries.length === 0 && (
          <p className="placeholder">
            {searching ? '見つかりませんでした' : '記事はありません'}
          </p>
        )}
        {groups.map(group => (
          <section
            key={group.key}
            className="day"
            aria-label={group.label || undefined}
          >
            {group.label && <h3 className="day-label">{group.label}</h3>}
            <ul className="entries">
              {group.entries.map(entry => (
                <EntryRow
                  key={entry.id}
                  entry={entry}
                  view={view}
                  route={route}
                  searching={searching}
                  now={now}
                  onToggle={patch => setState({ id: entry.id, patch })}
                  onPress={() => prefetch(entry.id)}
                />
              ))}
            </ul>
          </section>
        ))}
        {hasNextPage && (
          <div ref={sentinel} className="placeholder">
            <button type="button" className="tool" onClick={fetchNextPage}>
              さらに読み込む
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
