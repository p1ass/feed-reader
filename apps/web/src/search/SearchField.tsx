import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import type { Route } from '../route/model.ts'
import { navigate } from '../route/navigation.ts'
import { startEmbedder } from './embedder.ts'

export const SEARCH_INPUT_ID = 'search'
const DEBOUNCE_MS = 250

export function SearchField({ route }: { route: Route }) {
  const [text, setText] = useState(route.q)
  const [previousQ, setPreviousQ] = useState(route.q)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  if (route.q !== previousQ) {
    setPreviousQ(route.q)
    if (route.q !== text.trim()) setText(route.q)
  }

  useEffect(() => () => clearTimeout(timer.current), [])

  const push = (value: string, delay: number) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      const q = value.trim()
      if (q === route.q) return
      navigate(
        { ...route, q, entryId: null, original: false },
        { history: route.q !== '' && q !== '' ? 'replace' : 'push' },
      )
    }, delay)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    if (text === '') return e.currentTarget.blur()
    setText('')
    push('', 0)
  }

  return (
    <search className="search">
      <input
        id={SEARCH_INPUT_ID}
        type="search"
        className="search-input"
        placeholder="記事を検索 (/)"
        aria-label="記事を検索"
        autoComplete="off"
        enterKeyHint="search"
        value={text}
        onFocus={startEmbedder}
        onChange={e => {
          setText(e.target.value)
          push(e.target.value, DEBOUNCE_MS)
        }}
        onKeyDown={onKeyDown}
      />
    </search>
  )
}
