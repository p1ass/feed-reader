import type { EntryId } from '@feed-reader/shared/entries'
import { type View, viewPath } from '@feed-reader/shared/views'
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect } from 'react'
import { EditionView } from './digest/Edition.tsx'
import { EntryList } from './entries/EntryList.tsx'
import { Sheet } from './entries/Sheet.tsx'
import {
  hybridSearchQuery,
  keywordSearchQuery,
  listQuery,
  newEntryCountQuery,
  reloadFromFirstPage,
  treeQuery,
  useMarkViewRead,
} from './queries.ts'
import { MainHeader } from './route/MainHeader.tsx'
import {
  closeEntry,
  navigate,
  paneOf,
  showsList,
  tracksUnread,
  useRoute,
} from './route/navigation.ts'
import { startEmbedder, useEmbedder } from './search/embedder.ts'
import {
  pickResults,
  SEARCH_INPUT_ID,
  SearchField,
  searchStatus,
} from './search/SearchField.tsx'
import { useIsWide, useSidebarOpen } from './storage.ts'
import { Sidebar, SidebarGlyph, viewTitle } from './subscriptions/Sidebar.tsx'
import { useKeys } from './ui/keys.ts'
import { NoticeRegion } from './ui/Notice.tsx'

const allView: View = { kind: 'all' }
const REFRESH_AFTER_HIDDEN_MS = 3 * 60_000

function useRefreshAfterAway(enabled: boolean) {
  const client = useQueryClient()
  useEffect(() => {
    if (!enabled) return
    let hiddenAt: number | null = null
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= REFRESH_AFTER_HIDDEN_MS)
        void client.invalidateQueries({ queryKey: ['entries'] })
      hiddenAt = null
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [client, enabled])
}

export function App() {
  const route = useRoute()
  const view = route.view ?? allView
  const { data: tree } = useQuery(treeQuery)
  const searching = route.q !== ''
  const listing = showsList(route, view)
  const unreadOnly = route.unread && tracksUnread(view)
  const list = useInfiniteQuery(listQuery(route))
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
  const client = useQueryClient()
  const { data: arrivals } = useQuery({
    ...newEntryCountQuery(view, unreadOnly, asOf),
    enabled: listing && !searching && asOf !== undefined,
  })
  const markRead = useMarkViewRead()
  const title = viewTitle(view, tree)
  const [storedSidebarOpen, setSidebarOpen] = useSidebarOpen()
  const wide = useIsWide()
  const sidebarOpen = storedSidebarOpen || !wide
  const sheetOpen = route.entryId !== null
  const openIndex = entries.findIndex(e => e.id === route.entryId)
  useRefreshAfterAway(!sheetOpen)

  useEffect(() => {
    if (searching) startEmbedder()
  }, [searching])

  useEffect(() => {
    document.title = title ? `${title} - Feed Reader` : 'Feed Reader'
  }, [title])

  const markAllRead = () => {
    if (searching) return
    if (!window.confirm(`「${title}」の記事をすべて既読にしますか?`)) return
    markRead.mutate({ view, olderThan: asOf })
  }

  const open = (id: EntryId) =>
    navigate({ ...route, view, entryId: id, original: false })

  const step = (offset: number) => {
    const target = entries[openIndex + offset]
    if (openIndex < 0 || !target) return
    navigate(
      { ...route, view, entryId: target.id, original: false },
      { replace: true },
    )
  }

  useKeys({
    A: markAllRead,
    '/': () => document.getElementById(SEARCH_INPUT_ID)?.focus(),
    '[': () => wide && setSidebarOpen(!storedSidebarOpen),
    ...(sheetOpen && listing ? { j: () => step(1), k: () => step(-1) } : {}),
  })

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
      <section className="main" aria-label={title || '記事一覧'}>
        <div className="main-body" inert={sheetOpen}>
          <MainHeader
            route={route}
            view={view}
            title={title}
            search={<SearchField route={route} />}
            searchStatus={
              searching ? searchStatus(embedder, results, hybrid.isError) : null
            }
            leading={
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
            onMarkAllRead={markAllRead}
          />
          {listing ? (
            <EntryList
              key={`${viewPath(view)}:${unreadOnly}:${route.sort}`}
              view={view}
              route={route}
              entries={entries}
              searching={searching}
              status={
                searching ? (results ? 'success' : keyword.status) : list.status
              }
              hasNextPage={!searching && list.hasNextPage}
              fetchNextPage={() => {
                if (!list.isFetchingNextPage) void list.fetchNextPage()
              }}
              newCount={searching ? 0 : arrivals.count}
              onShowNew={() =>
                reloadFromFirstPage(client, view, unreadOnly, route.sort)
              }
              onRetry={() => void (searching ? keyword : list).refetch()}
            />
          ) : (
            <EditionView
              key={viewPath(view)}
              view={view}
              active={!sheetOpen}
              onOpen={open}
            />
          )}
        </div>
        {route.entryId !== null && (
          <Sheet
            entryId={route.entryId}
            backLabel={listing ? '一覧' : 'ダイジェスト'}
            onClose={() => closeEntry(route)}
            onStep={listing ? step : undefined}
          />
        )}
      </section>
      <NoticeRegion />
    </div>
  )
}
