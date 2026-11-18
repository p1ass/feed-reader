import { type View, viewPath } from '@feed-reader/shared/reader'
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect, useEffectEvent } from 'react'
import { Article } from './Article.tsx'
import { EntryList } from './EntryList.tsx'
import { startEmbedder, useEmbedder } from './embedder.ts'
import {
  entriesQuery,
  entryQuery,
  hybridSearchQuery,
  keywordSearchQuery,
  treeQuery,
  useMarkViewRead,
  useSetEntryState,
} from './queries.ts'
import { trackClick } from './reading.ts'
import { navigate, paneOf, useRoute } from './route.ts'
import {
  pickResults,
  SEARCH_INPUT_ID,
  SearchField,
  searchStatus,
} from './Search.tsx'
import { Sidebar, SidebarGlyph, viewTitle } from './Sidebar.tsx'
import { useIsWide, useSidebarOpen } from './storage.ts'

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
  const list = useInfiniteQuery(entriesQuery(view, route.unread, route.sort))
  const searching = route.q !== ''
  const embedder = useEmbedder()
  const keyword = useQuery(keywordSearchQuery(route.q, view))
  const hybrid = useQuery(
    hybridSearchQuery(route.q, view, embedder.kind === 'ready'),
  )
  const results = pickResults(keyword, hybrid)
  const entries = searching
    ? (results?.data.hits ?? [])
    : (list.data?.pages.flatMap(p => p.entries) ?? [])
  const asOf = list.data?.pages[0]?.as_of
  const { mutate: setState } = useSetEntryState()
  const markRead = useMarkViewRead()
  const title = viewTitle(view, tree)
  const [storedSidebarOpen, setSidebarOpen] = useSidebarOpen()
  const wide = useIsWide()
  const sidebarOpen = storedSidebarOpen || !wide

  const index = entries.findIndex(e => e.id === route.entryId)
  const current = index >= 0 ? entries[index] : undefined
  const nextId = entries[index + 1]?.id

  useEffect(() => {
    if (route.entryId !== null && nextId !== undefined) {
      void client.prefetchQuery(entryQuery(nextId))
    }
  }, [client, route.entryId, nextId])

  useEffect(() => {
    if (searching) startEmbedder()
  }, [searching])

  useEffect(() => {
    if (
      !searching &&
      entries.length - index <= 5 &&
      list.hasNextPage &&
      !list.isFetchingNextPage
    ) {
      void list.fetchNextPage()
    }
  }, [searching, entries.length, index, list])

  useEffect(() => {
    document.title = title ? `${title} - Feed Reader` : 'Feed Reader'
  }, [title])

  const markAllRead = () => {
    if (asOf === undefined || searching) return
    if (!window.confirm(`「${title}」の記事をすべて既読にしますか?`)) return
    markRead.mutate({ view, olderThan: asOf })
  }

  const select = (offset: number) => {
    const target = index < 0 ? entries[0] : entries[index + offset]
    if (!target) return
    navigate(
      { ...route, view, entryId: target.id, original: false },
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
      l: () =>
        current &&
        setState({ id: current.id, patch: { liked: !current.liked } }),
      m: () =>
        current && setState({ id: current.id, patch: { read: !current.read } }),
      v: () => {
        if (!current?.url) return
        trackClick(current.id)
        window.open(current.url, '_blank', 'noopener,noreferrer')
      },
      A: markAllRead,
      '/': () => document.getElementById(SEARCH_INPUT_ID)?.focus(),
      '[': () => wide && setSidebarOpen(!storedSidebarOpen),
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

  return (
    <div
      className="app"
      data-pane={paneOf(route)}
      data-sidebar={sidebarOpen ? 'open' : 'closed'}
    >
      <Sidebar
        tree={tree}
        route={route}
        current={view}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />
      <EntryList
        key={`${viewPath(view)}:${route.unread}:${route.sort}`}
        view={view}
        title={title}
        route={route}
        entries={entries}
        search={<SearchField route={route} />}
        sidebarToggle={
          sidebarOpen ? null : (
            <button
              type="button"
              className="sidebar-toggle"
              onClick={() => setSidebarOpen(true)}
              aria-label="サイドバーを開く"
              title="サイドバーを開く ( [ )"
            >
              <SidebarGlyph />
            </button>
          )
        }
        searchStatus={
          searching ? searchStatus(embedder, results, hybrid.isError) : null
        }
        status={
          searching ? (results ? 'success' : keyword.status) : list.status
        }
        hasNextPage={!searching && list.hasNextPage}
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
            <p className="placeholder">記事を選択してください (j / k で移動)</p>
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
