import { useState, useSyncExternalStore } from 'react'

export function useStoredState<T>(
  key: string,
  initial: T,
  parse: (raw: string) => T,
  serialize: (value: T) => string,
) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = localStorage.getItem(key)
      return raw === null ? initial : parse(raw)
    } catch {
      return initial
    }
  })
  const update = (next: T) => {
    setValue(next)
    try {
      localStorage.setItem(key, serialize(next))
    } catch {}
  }
  return [value, update] as const
}

export function useSidebarOpen() {
  return useStoredState(
    'feed-reader:sidebar-open',
    true,
    raw => raw !== 'false',
    String,
  )
}

export function useCollapsedFolders() {
  const [ids, setIds] = useStoredState<ReadonlySet<number>>(
    'feed-reader:collapsed-folders',
    new Set(),
    raw => {
      const parsed: unknown = JSON.parse(raw)
      return new Set(
        Array.isArray(parsed) ? parsed.filter(Number.isInteger) : [],
      )
    },
    set => JSON.stringify([...set]),
  )
  const toggle = (id: number) => {
    const next = new Set(ids)
    if (!next.delete(id)) next.add(id)
    setIds(next)
  }
  return [ids, toggle] as const
}

const wideQuery = '(width >= 760px)'

function subscribeWide(onChange: () => void) {
  const media = matchMedia(wideQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

export function useIsWide() {
  return useSyncExternalStore(
    subscribeWide,
    () => matchMedia(wideQuery).matches,
  )
}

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

export type EditionLayout = 'deck' | 'front'

export function useEditionLayout() {
  return useStoredState<EditionLayout>(
    'feed-reader:edition-layout',
    'deck',
    raw => (raw === 'front' ? 'front' : 'deck'),
    String,
  )
}

export const editionSizes = [15, 30, 50] as const

export function useEditionSize() {
  return useStoredState<number>(
    'feed-reader:edition-size',
    30,
    raw => editionSizes.find(n => String(n) === raw) ?? 30,
    String,
  )
}
