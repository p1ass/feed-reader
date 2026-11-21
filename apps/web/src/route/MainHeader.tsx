import { acceptsUnreadFilter, type View } from '@feed-reader/shared/views'
import {
  type KeyboardEvent,
  type ReactNode,
  type ToggleEvent,
  useId,
} from 'react'
import { useViewActions } from '../subscriptions/Subscriptions.tsx'
import { Link } from '../ui/Link.tsx'
import { type Mode, navigate, type Route, showsList } from './navigation.ts'

const modeLabels = [
  ['list', '一覧'],
  ['digest', 'ダイジェスト'],
] as const satisfies readonly (readonly [Mode, string])[]

const sortOrders = [
  ['newest', '新しい順'],
  ['oldest', '古い順'],
] as const

function ModeSwitch({ route, view }: { route: Route; view: View }) {
  return (
    <nav className="segmented mode-switch" aria-label="表示モード">
      {modeLabels.map(([mode, label]) => (
        <Link
          key={mode}
          to={{ ...route, view, mode, entryId: null, original: false, q: '' }}
          aria-current={route.mode === mode ? 'page' : undefined}
        >
          {label}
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
          {sortOrders.map(([sort, label]) => (
            <label key={sort}>
              <input
                type="radio"
                name={`${id}-sort`}
                checked={route.sort === sort}
                onChange={() => to({ sort })}
              />
              {label}
            </label>
          ))}
        </fieldset>
      </div>
    </>
  )
}

type MenuItem = {
  label: string
  hint?: string
  danger?: boolean
  run: () => void
}

function menuItems(menu: HTMLElement) {
  return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
  const items = menuItems(e.currentTarget)
  const at = items.indexOf(document.activeElement as HTMLElement)
  const target = {
    ArrowDown: items[(at + 1) % items.length],
    ArrowUp: items[(at - 1 + items.length) % items.length],
    Home: items[0],
    End: items.at(-1),
  }[e.key]
  if (!target) return
  e.preventDefault()
  target.focus()
}

function focusFirstItem(e: ToggleEvent<HTMLDivElement>) {
  if (e.newState === 'open') menuItems(e.currentTarget)[0]?.focus()
}

function OverflowMenu({
  items,
  dialog,
}: {
  items: MenuItem[]
  dialog: ReactNode
}) {
  const id = useId()
  return (
    <>
      <button
        type="button"
        className="tool icon-tool"
        popoverTarget={id}
        aria-haspopup="menu"
        aria-label="その他の操作"
        title="その他の操作"
      >
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
          <circle cx="4.5" cy="10" r="1.6" fill="currentColor" />
          <circle cx="10" cy="10" r="1.6" fill="currentColor" />
          <circle cx="15.5" cy="10" r="1.6" fill="currentColor" />
        </svg>
      </button>
      <div
        id={id}
        popover="auto"
        className="menu"
        role="menu"
        aria-label="その他の操作"
        onKeyDown={onMenuKey}
        onToggle={focusFirstItem}
      >
        {items.map(item => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={item.danger ? 'menu-item danger' : 'menu-item'}
            onClick={e => {
              e.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover()
              item.run()
            }}
          >
            {item.label}
            {item.hint && <kbd className="menu-hint">{item.hint}</kbd>}
          </button>
        ))}
      </div>
      {dialog}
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
