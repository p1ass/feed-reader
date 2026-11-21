import { useId, useRef, useState } from 'react'
import { useMarkOnScroll } from '../entries/store.ts'
import { FolderOrderDialog } from '../subscriptions/FolderOrder.tsx'
import { ThemeSwitch } from './Theme.tsx'

function MarkOnScrollSetting() {
  const [enabled, setEnabled] = useMarkOnScroll()
  return (
    <label className="menu-row" title="スクロールで通り過ぎた記事を既読にする">
      <span>スクロールで既読</span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={enabled}
        aria-checked={enabled}
        onChange={() => setEnabled(!enabled)}
      />
    </label>
  )
}

function GearGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export function SettingsButton({
  canReorderFolders,
}: {
  canReorderFolders: boolean
}) {
  const id = useId()
  const titleId = `${id}-title`
  const panel = useRef<HTMLDialogElement>(null)
  const [reordering, setReordering] = useState(false)
  return (
    <>
      <button
        type="button"
        className="tool icon-tool settings-button"
        popoverTarget={id}
        aria-label="設定"
        title="設定"
      >
        <GearGlyph />
      </button>
      <dialog
        ref={panel}
        id={id}
        popover="auto"
        className="menu settings-panel"
        aria-labelledby={titleId}
      >
        <header className="settings-header">
          <h2 id={titleId}>設定</h2>
          <button
            type="button"
            className="icon-button"
            popoverTarget={id}
            popoverTargetAction="hide"
            aria-label="閉じる"
            title="閉じる (Esc)"
          >
            ×
          </button>
        </header>
        <MarkOnScrollSetting />
        <ThemeSwitch />
        {canReorderFolders && (
          <button
            type="button"
            className="menu-item settings-link"
            onClick={() => {
              panel.current?.hidePopover()
              setReordering(true)
            }}
          >
            フォルダの並び替え
            <span aria-hidden="true">›</span>
          </button>
        )}
      </dialog>
      {reordering && <FolderOrderDialog onClose={() => setReordering(false)} />}
    </>
  )
}
