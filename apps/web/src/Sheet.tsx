import type { EntryId } from '@feed-reader/shared'
import { useEffect, useRef, useState } from 'react'
import { Article } from './Article.tsx'
import { openedByKeyboard, useKeys } from './keys.ts'
import type { Route } from './route.ts'

export function Sheet({
  route,
  entryId,
  backLabel,
  onClose,
  onStep,
}: {
  route: Route
  entryId: EntryId
  backLabel: string
  onClose: () => void
  onStep?: (offset: number) => void
}) {
  const ref = useRef<HTMLElement>(null)
  const [instant] = useState(openedByKeyboard)
  useKeys({ escape: onClose })

  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
  }, [])

  return (
    <div className="sheet-layer" data-instant={instant || undefined}>
      <div className="sheet-backdrop" aria-hidden="true" onClick={onClose} />
      <section
        ref={ref}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="記事"
        tabIndex={-1}
      >
        <header className="sheet-header">
          <button
            type="button"
            className="sheet-back"
            onClick={onClose}
            title="閉じる (Esc)"
          >
            <span aria-hidden="true">←</span> {backLabel}
          </button>
          {onStep && (
            <div className="sheet-steps">
              <button
                type="button"
                className="icon-button"
                onClick={() => onStep(-1)}
                aria-label="前の記事"
                title="前の記事 (k)"
              >
                ↑
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => onStep(1)}
                aria-label="次の記事"
                title="次の記事 (j)"
              >
                ↓
              </button>
            </div>
          )}
        </header>
        <div className="sheet-scroll" key={entryId}>
          <Article route={route} entryId={entryId} />
        </div>
      </section>
    </div>
  )
}
