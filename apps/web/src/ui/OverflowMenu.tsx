import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type ToggleEvent,
  useId,
} from 'react'
import { openedByKeyboard } from './keys.ts'

export type MenuItem = {
  label: string
  hint?: string
  tone?: 'danger'
  run: () => void
}

function menuItems(menu: HTMLElement) {
  return [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')]
}

function onMenuKey(e: KeyboardEvent<HTMLDivElement>) {
  const items = menuItems(e.currentTarget)
  const at = items.findIndex(item => item === document.activeElement)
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

function enterOnKeyboardOpen(e: ToggleEvent<HTMLDivElement>) {
  if (e.newState === 'open' && openedByKeyboard())
    menuItems(e.currentTarget)[0]?.focus()
}

function enterOnArrowDown(e: KeyboardEvent<HTMLButtonElement>) {
  if (e.key !== 'ArrowDown') return
  e.preventDefault()
  const menu = e.currentTarget.nextElementSibling
  if (!(menu instanceof HTMLElement)) return
  if (menu.matches(':popover-open')) menuItems(menu)[0]?.focus()
  else e.currentTarget.click()
}

function closeOnFocusLeave(e: FocusEvent<HTMLDivElement>) {
  const next = e.relatedTarget
  if (next instanceof Node && !e.currentTarget.contains(next))
    e.currentTarget.hidePopover()
}

export function OverflowMenu({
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
        onKeyDown={enterOnArrowDown}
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
        onToggle={enterOnKeyboardOpen}
        onBlur={closeOnFocusLeave}
      >
        {items.map(item => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={
              item.tone === 'danger' ? 'menu-item danger' : 'menu-item'
            }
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
