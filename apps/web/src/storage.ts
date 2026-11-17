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

export function useIsWide() {
  return useSyncExternalStore(
    onChange => {
      const media = matchMedia(wideQuery)
      media.addEventListener('change', onChange)
      return () => media.removeEventListener('change', onChange)
    },
    () => matchMedia(wideQuery).matches,
  )
}
