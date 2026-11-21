import type { EntryId } from '@feed-reader/shared/entries'
import { useEffect } from 'react'
import { sendEvents } from '../api.ts'

const IDLE_AFTER_MS = 60_000
const TICK_MS = 1_000

let lastInputAt = Date.now()
const inputEvents = [
  'keydown',
  'pointerdown',
  'pointermove',
  'wheel',
  'touchstart',
  'scroll',
]
for (const type of inputEvents) {
  document.addEventListener(
    type,
    () => {
      lastInputAt = Date.now()
    },
    { capture: true, passive: true },
  )
}

function engaged(now: number) {
  return (
    document.visibilityState === 'visible' &&
    document.hasFocus() &&
    now - lastInputAt < IDLE_AFTER_MS
  )
}

export function useDwell(entryId: EntryId | null) {
  useEffect(() => {
    if (entryId === null) return
    let dwellMs = 0
    let tickAt = Date.now()
    const tick = () => {
      const now = Date.now()
      if (engaged(now)) dwellMs += Math.min(now - tickAt, TICK_MS * 2)
      tickAt = now
    }
    const flush = () => {
      tick()
      const value = Math.round(dwellMs)
      dwellMs = 0
      if (value > 0)
        sendEvents([{ kind: 'dwell_ms', entry_id: entryId, value }])
    }
    const timer = setInterval(tick, TICK_MS)
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [entryId])
}

export function trackOpen(entryId: EntryId) {
  sendEvents([{ kind: 'open', entry_id: entryId }])
}

export function trackClick(entryId: EntryId) {
  sendEvents([{ kind: 'click', entry_id: entryId }])
}
