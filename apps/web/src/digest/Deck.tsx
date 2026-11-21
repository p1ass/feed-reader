import { displayTitle, type EntrySummary } from '@feed-reader/shared/entries'
import { type PointerEvent, type ReactNode, useCallback, useRef } from 'react'
import { trackClick } from '../entry-states/reading.ts'
import { FeedIcon } from '../ui/FeedIcon.tsx'
import { type KeyMap, useKeys } from '../ui/keys.ts'
import { clockTime, dayLabel, useNow } from '../ui/time.ts'
import type { DecisionKind } from './session.ts'

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
const easeOut = 'cubic-bezier(0.23, 1, 0.32, 1)'

const exitTransform: Record<DecisionKind, string> = {
  skip: 'translateX(-64px) rotate(-2deg)',
  save: 'translateY(-60px) scale(0.96)',
  like: 'translateX(64px) rotate(2deg)',
}

type Motion = 'forward' | 'back' | null

function flingGhost(card: HTMLElement | null, kind: DecisionKind, from = '') {
  if (!card || reducedMotion.matches) return
  const ghost = card.cloneNode(true) as HTMLElement
  ghost.classList.add('deck-ghost')
  ghost.removeAttribute('tabindex')
  ghost.setAttribute('aria-hidden', 'true')
  card.after(ghost)
  for (const old of [
    ...(card.parentElement?.querySelectorAll('.deck-ghost') ?? []),
  ].slice(0, -2))
    old.remove()
  ghost
    .animate(
      [
        { transform: from || 'none', opacity: 1 },
        { transform: exitTransform[kind], opacity: 0 },
      ],
      { duration: 170, easing: easeOut, fill: 'forwards' },
    )
    .finished.finally(() => ghost.remove())
    .catch(() => {})
}

function classifySwipe(dx: number, dy: number, vx: number, vy: number) {
  if (dy < -90 || (vy < -0.6 && Math.abs(vy) > Math.abs(vx))) return 'save'
  if (dx < -90 || vx < -0.6) return 'skip'
  if (dx > 90 || vx > 0.6) return 'like'
  return null
}

function useSwipe(
  onSwipe: (kind: DecisionKind, from: string) => void,
  onTap: () => void,
) {
  const drag = useRef<{
    id: number
    x: number
    y: number
    samples: { x: number; y: number; t: number }[]
    moving: boolean
  } | null>(null)

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || drag.current) return
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      samples: [{ x: e.clientX, y: e.clientY, t: e.timeStamp }],
      moving: false,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moving && Math.hypot(dx, dy) > 10) {
      d.moving = true
      for (const a of e.currentTarget.getAnimations()) a.cancel()
    }
    d.samples = [...d.samples, { x: e.clientX, y: e.clientY, t: e.timeStamp }]
    d.samples = d.samples.slice(-6)
    if (d.moving)
      e.currentTarget.style.transform = `translate(${dx}px, ${Math.min(dy, 0) + Math.max(dy, 0) * 0.25}px) rotate(${dx / 28}deg)`
  }

  const onPointerEnd = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    const el = e.currentTarget
    if (!d.moving) {
      if (e.type === 'pointerup') onTap()
      return
    }
    const start = { x: d.x, y: d.y, t: e.timeStamp }
    const first = d.samples[0] ?? start
    const last = d.samples.at(-1) ?? start
    const dt = Math.max(last.t - first.t, 1)
    const kind = classifySwipe(
      e.clientX - d.x,
      e.clientY - d.y,
      (last.x - first.x) / dt,
      (last.y - first.y) / dt,
    )
    const from = el.style.transform
    el.style.transform = ''
    if (kind) onSwipe(kind, from)
    else
      el.animate([{ transform: from }, { transform: 'none' }], {
        duration: 220,
        easing: easeOut,
      })
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
  }
}

function DeckAction({
  label,
  kbd,
  primary = false,
  disabled = false,
  onClick,
}: {
  label: string
  kbd: ReactNode
  primary?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={primary ? 'tool primary' : 'tool'}
      onClick={onClick}
      disabled={disabled}
    >
      {label}
      <kbd className="deck-kbd">{kbd}</kbd>
    </button>
  )
}

export function Deck({
  entry,
  active,
  canUndo,
  onDecide,
  onUndo,
  onOpen,
}: {
  entry: EntrySummary
  active: boolean
  canUndo: boolean
  onDecide: (kind: DecisionKind) => void
  onUndo: () => void
  onOpen: () => void
}) {
  const now = useNow()
  const card = useRef<HTMLElement>(null)
  const motion = useRef<Motion>(null)

  // ref コールバックの参照が変わると再描画のたびに付け直されるので固定する
  const enter = useCallback((el: HTMLElement | null) => {
    card.current = el
    if (!el) return
    const kind = motion.current
    motion.current = null
    if (!kind || reducedMotion.matches) return
    el.animate(
      kind === 'back'
        ? [
            { transform: 'translateX(-36px)', opacity: 0.35 },
            { transform: 'none', opacity: 1 },
          ]
        : [
            { transform: 'translateY(10px) scale(0.975)', opacity: 0.6 },
            { transform: 'none', opacity: 1 },
          ],
      { duration: 150, easing: easeOut },
    )
  }, [])

  const decide = (kind: DecisionKind, from = '') => {
    flingGhost(card.current, kind, from)
    motion.current = 'forward'
    onDecide(kind)
  }

  const undo = () => {
    if (!canUndo) return
    motion.current = 'back'
    onUndo()
  }

  const swipe = useSwipe(decide, onOpen)

  const deckKeys: KeyMap = {
    arrowright: e => !e.repeat && decide('skip'),
    space: e => !e.repeat && decide('skip'),
    arrowup: e => !e.repeat && decide('save'),
    s: e => !e.repeat && decide('save'),
    l: e => !e.repeat && decide('like'),
    enter: onOpen,
    o: onOpen,
    arrowleft: undo,
    z: undo,
    v: () => {
      if (!entry.url) return
      trackClick(entry.id)
      window.open(entry.url, '_blank', 'noopener,noreferrer')
    },
  }
  useKeys(active ? deckKeys : {})

  return (
    <div className="deck">
      <div className="deck-stage">
        <article
          key={entry.id}
          ref={enter}
          className="deck-card"
          data-thumb={entry.thumbnail_url ? true : undefined}
          aria-label={displayTitle(entry) || '(無題)'}
          {...swipe}
        >
          {entry.thumbnail_url && (
            <div className="deck-thumb">
              <img
                src={entry.thumbnail_url}
                alt=""
                referrerPolicy="no-referrer"
                decoding="async"
                draggable={false}
                onError={e => e.currentTarget.parentElement?.remove()}
              />
            </div>
          )}
          <div className="deck-text">
            <p className="deck-meta">
              <FeedIcon feedId={entry.feed_id} title={entry.feed_title} />
              <span className="deck-feed">{entry.feed_title}</span>
              <time dateTime={new Date(entry.sort_at).toISOString()}>
                {dayLabel(entry.sort_at, now)} {clockTime(entry.sort_at)}
              </time>
              {entry.starred && <span className="badge star">保存済み</span>}
              {entry.liked && <span className="badge like">いいね済み</span>}
            </p>
            <h2 className="deck-title">{displayTitle(entry) || '(無題)'}</h2>
            {entry.excerpt && <p className="deck-excerpt">{entry.excerpt}</p>}
          </div>
        </article>
      </div>
      <div className="deck-actions">
        <DeckAction label="戻す" kbd="←" disabled={!canUndo} onClick={undo} />
        <DeckAction
          label="スキップ"
          kbd="→"
          primary
          onClick={() => decide('skip')}
        />
        <DeckAction label="保存" kbd="↑" onClick={() => decide('save')} />
        <DeckAction label="いいね" kbd="L" onClick={() => decide('like')} />
        <DeckAction label="開く" kbd="↵" onClick={onOpen} />
      </div>
    </div>
  )
}
