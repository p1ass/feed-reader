import { useStoredState } from '../ui/stored-state.ts'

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
