import { SortOrder } from '@feed-reader/shared/entries'
import { acceptsUnreadFilter, type View } from '@feed-reader/shared/views'
import { type ReactNode, useId } from 'react'
import { useViewActions } from '../subscriptions/ViewActions.tsx'
import { Link } from '../ui/Link.tsx'
import { OverflowMenu } from '../ui/OverflowMenu.tsx'
import { Mode, type Route, showsList } from './model.ts'
import { navigate } from './navigation.ts'

const modeLabels = {
  list: '一覧',
  digest: 'ダイジェスト',
} as const satisfies Record<Mode, string>

const sortLabels = {
  newest: '新しい順',
  oldest: '古い順',
} as const satisfies Record<SortOrder, string>

function ModeSwitch({ route, view }: { route: Route; view: View }) {
  return (
    <nav className="segmented mode-switch" aria-label="表示モード">
      {Mode.options.map(mode => (
        <Link
          key={mode}
          to={{ ...route, view, mode, entryId: null, original: false, q: '' }}
          aria-current={route.mode === mode ? 'page' : undefined}
        >
          {modeLabels[mode]}
        </Link>
      ))}
    </nav>
  )
}

function DisplayMenu({ route, view }: { route: Route; view: View }) {
  const id = useId()
  const to = (patch: Partial<Route>) =>
    navigate({ ...route, view, entryId: null, original: false, ...patch })
  return (
    <>
      <button
        type="button"
        className="tool"
        popoverTarget={id}
        aria-label="表示の設定"
      >
        表示
      </button>
      <div id={id} popover="auto" className="menu display-menu">
        {acceptsUnreadFilter(view) && (
          <label className="menu-row">
            <span>未読のみ</span>
            <input
              type="checkbox"
              role="switch"
              className="switch"
              checked={route.unread}
              aria-checked={route.unread}
              onChange={() => to({ unread: !route.unread })}
            />
          </label>
        )}
        <fieldset className="segmented">
          <legend className="visually-hidden">並び順</legend>
          {SortOrder.options.map(sort => (
            <label key={sort}>
              <input
                type="radio"
                name={`${id}-sort`}
                checked={route.sort === sort}
                onChange={() => to({ sort })}
              />
              {sortLabels[sort]}
            </label>
          ))}
        </fieldset>
      </div>
    </>
  )
}

export function MainHeader({
  route,
  view,
  title,
  search,
  searchStatus,
  leading,
  onMarkAllRead,
}: {
  route: Route
  view: View
  title: string
  search: ReactNode
  searchStatus: string | null
  leading: ReactNode
  onMarkAllRead: () => void
}) {
  const actions = useViewActions(view, route)
  return (
    <header className="main-header">
      <Link
        to={{ ...route, view: null, entryId: null, original: false }}
        className="back"
        aria-label="フィード一覧に戻る"
      >
        ←
      </Link>
      {leading}
      <h2 className="pane-title">{title}</h2>
      <div className="header-search">{search}</div>
      <div className="header-tools">
        {acceptsUnreadFilter(view) && <ModeSwitch route={route} view={view} />}
        {showsList(route, view) && <DisplayMenu route={route} view={view} />}
        <OverflowMenu
          items={[
            { label: 'すべて既読', hint: '⇧A', run: onMarkAllRead },
            ...actions.items,
          ]}
          dialog={actions.dialog}
        />
      </div>
      {searchStatus !== null && (
        <p className="search-status" aria-live="polite">
          {searchStatus}
        </p>
      )}
    </header>
  )
}
