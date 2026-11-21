import { useState } from 'react'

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
