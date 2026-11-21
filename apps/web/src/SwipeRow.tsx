import type { EntryStatePatch } from '@feed-reader/shared/entry-states'
import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState,
} from 'react'

const activationDistance = 10
const commitDistance = 80
const overdragResistance = 0.3
// OS の「戻る」ジェスチャーと競合するので、画面の端から始まる操作は受け付けない
const screenEdgeWidth = 20

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

type Side = 'like' | 'save'

type Drag = {
  id: number
  row: HTMLElement
  x: number
  active: boolean
  side: Side
  armed: boolean
  offset: number
}

function resist(distance: number) {
  if (distance <= commitDistance) return distance
  return commitDistance + (distance - commitDistance) * overdragResistance
}

export function SwipeRow({
  id,
  starred,
  liked,
  onToggle,
  children,
}: {
  id: number
  starred: boolean
  liked: boolean
  onToggle: (patch: EntryStatePatch) => void
  children: ReactNode
}) {
  const drag = useRef<Drag | null>(null)
  const settling = useRef<Animation | null>(null)
  const swiped = useRef(false)
  const [side, setSide] = useState<Side | null>(null)
  const [armed, setArmed] = useState(false)

  const reset = () => {
    setSide(null)
    setArmed(false)
  }

  const onPointerDown = (e: PointerEvent<HTMLLIElement>) => {
    if (e.pointerType !== 'touch' || !e.isPrimary) return
    settling.current?.cancel()
    settling.current = null
    reset()
    swiped.current = false
    const row = e.currentTarget.querySelector<HTMLElement>(':scope > .entry')
    if (
      !row ||
      e.clientX < screenEdgeWidth ||
      e.clientX > window.innerWidth - screenEdgeWidth
    )
      return
    drag.current = {
      id: e.pointerId,
      row,
      x: e.clientX,
      active: false,
      side: 'like',
      armed: false,
      offset: 0,
    }
  }

  const onPointerMove = (e: PointerEvent<HTMLLIElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const dx = e.clientX - d.x
    if (!d.active && Math.abs(dx) < activationDistance) return
    d.active = true
    swiped.current = true
    const distance = Math.max(Math.abs(dx) - activationDistance, 0)
    d.side = dx > 0 ? 'like' : 'save'
    d.armed = distance >= commitDistance
    d.offset = Math.sign(dx) * resist(distance)
    setSide(d.side)
    setArmed(d.armed)
    d.row.style.translate = `${d.offset}px 0`
  }

  const settle = (row: HTMLElement, offset: number) => {
    row.style.translate = ''
    if (reducedMotion.matches) return reset()
    const animation = row.animate(
      [{ translate: `${offset}px 0` }, { translate: '0 0' }],
      { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
    )
    settling.current = animation
    animation.finished.then(
      () => {
        if (settling.current === animation) reset()
      },
      () => {},
    )
  }

  const finish = (e: PointerEvent<HTMLLIElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    if (!d.active) return
    if (e.type === 'pointerup' && d.armed)
      onToggle(d.side === 'like' ? { liked: !liked } : { starred: !starred })
    settle(d.row, d.offset)
  }

  const onClickCapture = (e: MouseEvent<HTMLLIElement>) => {
    if (!swiped.current) return
    swiped.current = false
    e.preventDefault()
    e.stopPropagation()
  }

  const action =
    side === 'like'
      ? { glyph: liked ? '♡' : '♥', label: liked ? '取り消す' : 'いいね' }
      : { glyph: starred ? '☆' : '★', label: starred ? '取り消す' : '保存' }

  return (
    <li
      data-entry-id={id}
      data-swipe={side ?? undefined}
      data-armed={armed || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onClickCapture={onClickCapture}
    >
      {side && (
        <span className="swipe-action" aria-hidden="true">
          <span className="swipe-glyph">{action.glyph}</span>
          {action.label}
        </span>
      )}
      {children}
    </li>
  )
}
