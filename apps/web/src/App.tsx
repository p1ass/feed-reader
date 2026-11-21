import type { EntryId } from '@feed-reader/shared/entries'
import { listScope, viewPath } from '@feed-reader/shared/views'
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect } from 'react'
import { Digest } from './digest/Digest.tsx'
import { EntryList } from './entries/EntryList.tsx'
import {
  listQuery,
  newEntryCountQuery,
  reloadFromFirstPage,
  useRefreshAfterAway,
} from './entries/queries.ts'
import { Sheet } from './entries/Sheet.tsx'
import { useMarkViewRead } from './entry-states/queries.ts'
import { MainHeader } from './route/MainHeader.tsx'
import { paneOf, showsList, viewOf } from './route/model.ts'
import { closeEntry, navigate, useRoute } from './route/navigation.ts'
import { useSearch } from './search/queries.ts'
import { SEARCH_INPUT_ID, SearchField } from './search/SearchField.tsx'
import { viewTitle } from './subscriptions/model.ts'
import { treeQuery } from './subscriptions/queries.ts'
import { Sidebar, SidebarGlyph } from './subscriptions/Sidebar.tsx'
import { useSidebarOpen } from './subscriptions/store.ts'
import { useKeys } from './ui/keys.ts'
import { NoticeRegion } from './ui/Notice.tsx'
import { useIsWide } from './ui/viewport.ts'

export function App() {
  const route = useRoute()
  const view = viewOf(route)
  const { data: tree } = useQuery(treeQuery)
  const searching = route.q !== ''
  const listing = showsList(route, view)
  const scope = listScope(view, route.unread)
  const list = useInfiniteQuery(listQuery(route))
  const search = useSearch(route.q, view)
  const entries = searching
    ? search.hits
    : (list.data?.pages.flatMap(p => p.entries) ?? [])
  const asOf = list.data?.pages[0]?.as_of
  const client = useQueryClient()
  const { data: arrivals } = useQuery({
    ...newEntryCountQuery(scope, asOf),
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
      { history: 'replace' },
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
            searchStatus={search.summary}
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
              key={`${viewPath(view)}:${scope.unreadOnly}:${route.sort}`}
              view={view}
              route={route}
              entries={entries}
              searching={searching}
              status={searching ? search.status : list.status}
              hasNextPage={!searching && list.hasNextPage}
              fetchNextPage={() => {
                if (!list.isFetchingNextPage) void list.fetchNextPage()
              }}
              newCount={searching ? 0 : arrivals.count}
              onShowNew={() => reloadFromFirstPage(client, scope, route.sort)}
              onRetry={() => (searching ? search.retry() : void list.refetch())}
            />
          ) : (
            <Digest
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
