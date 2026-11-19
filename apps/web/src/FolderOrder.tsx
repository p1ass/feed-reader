import type { FolderId } from '@feed-reader/shared'
import type { FolderTree } from '@feed-reader/shared/reader'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  type PointerEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { api } from './api.ts'
import { treeQuery } from './queries.ts'

const EDGE_ZONE_PX = 44
const EDGE_SPEED_PX_PER_SEC = 480
const ANNOUNCE_DELAY_MS = 500

type Drag = {
  id: FolderId
  pointerId: number
  from: number
  to: number
  pitch: number
  startY: number
  startScroll: number
  offset: number
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max)

function locate(drag: Drag, y: number, scrollTop: number, count: number): Drag {
  const offset = clamp(
    y - drag.startY + scrollTop - drag.startScroll,
    -drag.from * drag.pitch,
    (count - 1 - drag.from) * drag.pitch,
  )
  return { ...drag, offset, to: drag.from + Math.round(offset / drag.pitch) }
}

function rowOffset(drag: Drag | null, id: FolderId, index: number) {
  if (!drag) return 0
  if (id === drag.id) return drag.offset
  if (index > drag.from && index <= drag.to) return -drag.pitch
  if (index < drag.from && index >= drag.to) return drag.pitch
  return 0
}

function withOrder(tree: FolderTree, ids: FolderId[]): FolderTree {
  const rank = new Map(ids.map((id, index) => [id, index]))
  const rankOf = (id: FolderId) => rank.get(id) ?? ids.length
  return {
    ...tree,
    folders: tree.folders.toSorted((a, b) => rankOf(a.id) - rankOf(b.id)),
  }
}

function useReorderFolders(beforeRollback: () => void) {
  const client = useQueryClient()
  const confirmed = useRef<FolderId[] | null>(null)
  const latest = useRef<FolderId[] | null>(null)
  const show = (ids: FolderId[]) =>
    client.setQueryData<FolderTree>(
      treeQuery.queryKey,
      tree => tree && withOrder(tree, ids),
    )
  const mutation = useMutation({
    scope: { id: 'folder-order' },
    mutationFn: api.reorderFolders,
    onSuccess: (_result, ids) => {
      confirmed.current = ids
    },
    onError: (_error, ids) => {
      if (ids !== latest.current || !confirmed.current) return
      beforeRollback()
      show(confirmed.current)
    },
    onSettled: (_result, _error, ids) => {
      if (ids !== latest.current) return
      void client.invalidateQueries({ queryKey: treeQuery.queryKey })
    },
  })
  const reorder = (current: FolderId[], ids: FolderId[]) => {
    confirmed.current ??= current
    latest.current = ids
    void client.cancelQueries(
      { queryKey: treeQuery.queryKey },
      { revert: false },
    )
    show(ids)
    mutation.mutate(ids)
  }
  return { reorder, saving: mutation.isPending, failed: mutation.isError }
}

function useRowMotion(list: React.RefObject<HTMLOListElement | null>) {
  const rects = useRef<Map<string, number> | null>(null)
  const focused = useRef<Element | null>(null)
  const rows = () =>
    list.current?.querySelectorAll<HTMLElement>('[data-folder-id]') ?? []

  useLayoutEffect(() => {
    const before = rects.current
    if (!before) return
    rects.current = null
    const active = focused.current
    if (active instanceof HTMLElement && document.activeElement !== active) {
      active.focus({ preventScroll: true })
    }
    active?.closest('[data-folder-id]')?.scrollIntoView({ block: 'nearest' })
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const row of rows()) {
      const top = before.get(row.dataset.folderId ?? '')
      if (top === undefined) continue
      const delta = top - row.getBoundingClientRect().top
      if (delta === 0) continue
      row.animate(
        { translate: [`0 ${delta}px`, '0 0'] },
        { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
      )
    }
  })

  return () => {
    focused.current = document.activeElement
    rects.current = new Map(
      [...rows()].map(row => [
        row.dataset.folderId ?? '',
        row.getBoundingClientRect().top,
      ]),
    )
  }
}

function GripGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <g fill="currentColor">
        <circle cx="5.5" cy="3.5" r="1.25" />
        <circle cx="10.5" cy="3.5" r="1.25" />
        <circle cx="5.5" cy="8" r="1.25" />
        <circle cx="10.5" cy="8" r="1.25" />
        <circle cx="5.5" cy="12.5" r="1.25" />
        <circle cx="10.5" cy="12.5" r="1.25" />
      </g>
    </svg>
  )
}

export function FolderOrderDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const pointerY = useRef(0)
  const announceTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const { data: tree } = useQuery(treeQuery)
  const folders = tree?.folders ?? []
  const count = folders.length
  const [drag, setDrag] = useState<Drag | null>(null)
  const [closing, setClosing] = useState(false)
  const [notice, setNotice] = useState('')
  const captureRows = useRowMotion(list)
  const { reorder, saving, failed } = useReorderFolders(captureRows)
  const dragging = drag !== null

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    title.current?.focus()
  }, [])

  useEffect(() => () => clearTimeout(announceTimer.current), [])

  useEffect(() => {
    if (!closing || saving) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 保存の完了はイベントとして受け取れない
    setClosing(false)
    if (!failed) dialog.current?.close()
  }, [closing, saving, failed])

  useEffect(() => {
    if (!dragging) return
    document.documentElement.dataset.folderDragging = ''
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      const element = list.current
      if (element) {
        const { top, bottom } = element.getBoundingClientRect()
        const y = pointerY.current
        const depth =
          y < top + EDGE_ZONE_PX
            ? y - top - EDGE_ZONE_PX
            : Math.max(0, y - bottom + EDGE_ZONE_PX)
        const speed = clamp(depth / EDGE_ZONE_PX, -1.5, 1.5)
        if (speed !== 0) {
          element.scrollTop +=
            (speed * EDGE_SPEED_PX_PER_SEC * (now - last)) / 1000
          const scrollTop = element.scrollTop
          setDrag(d => d && locate(d, y, scrollTop, count))
        }
      }
      last = now
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      delete document.documentElement.dataset.folderDragging
    }
  }, [dragging, count])

  const announce = (text: string) => {
    setNotice('')
    clearTimeout(announceTimer.current)
    announceTimer.current = setTimeout(() => setNotice(text), ANNOUNCE_DELAY_MS)
  }

  const moveTo = (id: FolderId, to: number) => {
    const ids = folders.map(f => f.id)
    const from = ids.indexOf(id)
    if (from < 0 || to < 0 || to >= count || to === from) return
    captureRows()
    reorder(ids, ids.toSpliced(from, 1).toSpliced(to, 0, id))
    const name = folders[from]?.name
    announce(`${name}を${to + 1}番目に移動しました`)
  }

  const startDrag = (e: PointerEvent<HTMLElement>, id: FolderId) => {
    const element = list.current
    const row = e.currentTarget.closest<HTMLElement>('[data-folder-id]')
    if (drag || e.button !== 0 || !element || !row) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    pointerY.current = e.clientY
    setDrag({
      id,
      pointerId: e.pointerId,
      from: folders.findIndex(f => f.id === id),
      to: folders.findIndex(f => f.id === id),
      pitch:
        row.offsetHeight +
        (Number.parseFloat(getComputedStyle(element).rowGap) || 0),
      startY: e.clientY,
      startScroll: element.scrollTop,
      offset: 0,
    })
  }

  const followDrag = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerId !== drag?.pointerId) return
    pointerY.current = e.clientY
    const scrollTop = list.current?.scrollTop ?? 0
    setDrag(d => d && locate(d, e.clientY, scrollTop, count))
  }

  const endDrag = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerId !== drag?.pointerId) return
    const scrollTop = list.current?.scrollTop ?? 0
    const { id, to } = locate(drag, e.clientY, scrollTop, count)
    captureRows()
    setDrag(null)
    moveTo(id, to)
  }

  const cancelDrag = () => {
    captureRows()
    setDrag(null)
  }

  const abandonDrag = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerId === drag?.pointerId) cancelDrag()
  }

  const requestClose = () => {
    if (saving) setClosing(true)
    else dialog.current?.close()
  }

  const onCancel = (e: SyntheticEvent<HTMLDialogElement>) => {
    if (dragging) {
      e.preventDefault()
      cancelDrag()
    } else if (saving) {
      e.preventDefault()
      setClosing(true)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="modal folder-order"
      aria-labelledby={titleId}
      onCancel={onCancel}
      onClose={onClose}
    >
      <h2 ref={title} id={titleId} className="modal-title" tabIndex={-1}>
        フォルダの並び替え
      </h2>
      <ol
        ref={list}
        className="folder-order-list"
        data-dragging={dragging || undefined}
      >
        {folders.map((folder, index) => (
          <li
            key={folder.id}
            className="folder-order-row"
            data-folder-id={folder.id}
            data-lifted={drag?.id === folder.id || undefined}
            style={
              drag
                ? { translate: `0 ${rowOffset(drag, folder.id, index)}px` }
                : undefined
            }
          >
            <span
              className="folder-order-handle"
              role="presentation"
              onPointerDown={e => startDrag(e, folder.id)}
              onPointerMove={followDrag}
              onPointerUp={endDrag}
              onPointerCancel={abandonDrag}
              onLostPointerCapture={abandonDrag}
            >
              <GripGlyph />
            </span>
            <span className="folder-order-name">{folder.name}</span>
            <button
              type="button"
              className="icon-button"
              aria-label={`${folder.name}を上へ移動`}
              aria-disabled={index === 0}
              onClick={() => moveTo(folder.id, index - 1)}
            >
              ↑
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`${folder.name}を下へ移動`}
              aria-disabled={index === count - 1}
              onClick={() => moveTo(folder.id, index + 1)}
            >
              ↓
            </button>
          </li>
        ))}
      </ol>
      <p className="visually-hidden" role="status">
        {notice}
      </p>
      {failed && (
        <p className="modal-message" role="alert">
          並び順を保存できなかったため、元の順序に戻しました。
        </p>
      )}
      <div className="modal-actions">
        <button type="button" className="tool primary" onClick={requestClose}>
          {closing ? '保存しています…' : '完了'}
        </button>
      </div>
    </dialog>
  )
}
