import { type View, viewPath } from '@feed-reader/shared/reader'
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect, useEffectEvent } from 'react'
import { Article } from './Article.tsx'
import { EntryList } from './EntryList.tsx'
import {
  entriesQuery,
  entryQuery,
  treeQuery,
  useMarkViewRead,
  useSetEntryState,
} from './queries.ts'
import { trackClick } from './reading.ts'
import { navigate, useRoute } from './route.ts'
import { Sidebar, viewTitle } from './Sidebar.tsx'

const allView: View = { kind: 'all' }

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

export function App() {
  const route = useRoute()
  const view = route.view ?? allView
  const client = useQueryClient()
  const { data: tree } = useQuery(treeQuery)
  const list = useInfiniteQuery(entriesQuery(view, route.unread))
  const entries = list.data?.pages.flatMap(p => p.entries) ?? []
  const asOf = list.data?.pages[0]?.as_of
  const { mutate: setState } = useSetEntryState()
  const markRead = useMarkViewRead()
  const title = viewTitle(view, tree)

  const index = entries.findIndex(e => e.id === route.entryId)
  const current = index >= 0 ? entries[index] : undefined
  const nextId = entries[index + 1]?.id

  useEffect(() => {
    if (route.entryId !== null && nextId !== undefined) {
      void client.prefetchQuery(entryQuery(nextId))
    }
  }, [client, route.entryId, nextId])

  useEffect(() => {
    if (
      entries.length - index <= 5 &&
      list.hasNextPage &&
      !list.isFetchingNextPage
    ) {
      void list.fetchNextPage()
    }
  }, [entries.length, index, list])

  useEffect(() => {
    document.title = title ? `${title} - Feed Reader` : 'Feed Reader'
  }, [title])

  const markAllRead = () => {
    if (asOf === undefined) return
    if (!window.confirm(`「${title}」の記事をすべて既読にしますか?`)) return
    markRead.mutate({ view, olderThan: asOf })
  }

  const select = (offset: number) => {
    const target = index < 0 ? entries[0] : entries[index + offset]
    if (!target) return
    navigate(
      { view, entryId: target.id, unread: route.unread, original: false },
      { replace: route.entryId !== null },
    )
  }

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
    const actions: Record<string, () => void> = {
      j: () => select(1),
      k: () => select(-1),
      s: () =>
        current &&
        setState({ id: current.id, patch: { starred: !current.starred } }),
      m: () =>
        current && setState({ id: current.id, patch: { read: !current.read } }),
      v: () => {
        if (!current?.url) return
        trackClick(current.id)
        window.open(current.url, '_blank', 'noopener,noreferrer')
      },
      A: markAllRead,
    }
    const action = actions[e.key]
    if (!action || (e.key === 'A') !== e.shiftKey) return
    e.preventDefault()
    action()
  })

  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const pane = route.entryId !== null ? 'article' : route.view ? 'list' : 'nav'
  return (
    <div className="app" data-pane={pane}>
      <Sidebar tree={tree} route={route} current={view} />
      <EntryList
        key={`${viewPath(view)}:${route.unread}`}
        view={view}
        title={title}
        route={route}
        entries={entries}
        status={list.status}
        hasNextPage={list.hasNextPage}
        fetchNextPage={() => void list.fetchNextPage()}
        onMarkAllRead={markAllRead}
        onRefresh={() => void client.invalidateQueries()}
      />
      <section className="reader" aria-label="記事">
        <header className="pane-header reader-header">
          <button
            type="button"
            className="back"
            onClick={() =>
              navigate({ ...route, entryId: null, original: false })
            }
            aria-label="記事一覧に戻る"
          >
            ←
          </button>
        </header>
        <div className="pane-scroll" key={route.entryId}>
          {route.entryId === null ? (
            <p className="placeholder">記事を選んでください (j / k で移動)</p>
          ) : (
            <Article
              key={route.entryId}
              route={route}
              entryId={route.entryId}
            />
          )}
        </div>
      </section>
    </div>
  )
}
