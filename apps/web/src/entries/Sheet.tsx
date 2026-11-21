import type { EntryId } from '@feed-reader/shared/entries'
import { useEffect, useRef, useState } from 'react'
import { ErrorBoundary } from '../ui/ErrorBoundary.tsx'
import { openedByKeyboard, useKeys } from '../ui/keys.ts'
import { Article } from './Article.tsx'

export function Sheet({
  entryId,
  backLabel,
  onClose,
  onStep,
}: {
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
          <ErrorBoundary
            fallback={
              <p className="placeholder" role="alert">
                記事を表示できませんでした
              </p>
            }
          >
            <Article entryId={entryId} />
          </ErrorBoundary>
        </div>
      </section>
    </div>
  )
}
