import { useEffect, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

export type NoticeAction = { label: string; run: () => void }
export type Notice = { id: number; message: string; action?: NoticeAction }

const VISIBLE_MS = 6000

let current: Notice | null = null
let nextId = 0
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

export function notify(message: string, action?: NoticeAction) {
  current = { id: nextId++, message, ...(action && { action }) }
  emit()
}

export function notifyRetry(message: string, run: () => void) {
  notify(message, { label: '再試行', run })
}

function dismiss(id: number) {
  if (current?.id !== id) return
  current = null
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function NoticeCard({ notice }: { notice: Notice }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const expire = () => {
      if (ref.current?.matches(':hover, :focus-within'))
        timer = setTimeout(expire, 1000)
      else dismiss(notice.id)
    }
    let timer = setTimeout(expire, VISIBLE_MS)
    return () => clearTimeout(timer)
  }, [notice.id])

  return (
    <div className="notice" ref={ref}>
      <p className="notice-message">{notice.message}</p>
      {notice.action && (
        <button
          type="button"
          className="tool"
          onClick={() => {
            dismiss(notice.id)
            notice.action?.run()
          }}
        >
          {notice.action.label}
        </button>
      )}
      <button
        type="button"
        className="tool icon-tool"
        aria-label="閉じる"
        onClick={() => dismiss(notice.id)}
      >
        ×
      </button>
    </div>
  )
}

export function NoticeRegion() {
  const notice = useSyncExternalStore(subscribe, () => current)
  return createPortal(
    <div className="notice-region" role="status">
      {notice && <NoticeCard key={notice.id} notice={notice} />}
    </div>,
    document.body,
  )
}
