import { useSyncExternalStore } from 'react'

const markOnScrollKey = 'feed-reader:mark-read-on-scroll'
const markOnScrollListeners = new Set<() => void>()

function storedMarkOnScroll() {
  try {
    return localStorage.getItem(markOnScrollKey) !== 'off'
  } catch {
    return true
  }
}

function subscribeMarkOnScroll(onChange: () => void) {
  markOnScrollListeners.add(onChange)
  return () => markOnScrollListeners.delete(onChange)
}

export function useMarkOnScroll() {
  const enabled = useSyncExternalStore(
    subscribeMarkOnScroll,
    storedMarkOnScroll,
  )
  const set = (next: boolean) => {
    try {
      localStorage.setItem(markOnScrollKey, next ? 'on' : 'off')
    } catch {}
    for (const listener of markOnScrollListeners) listener()
  }
  return [enabled, set] as const
}
