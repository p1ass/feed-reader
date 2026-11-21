import type { SearchResult } from '@feed-reader/shared/search'
import type { UseQueryResult } from '@tanstack/react-query'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { navigate, type Route } from '../route/navigation.ts'
import { type EmbedderState, startEmbedder } from './embedder.ts'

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
        { replace: route.q !== '' && q !== '' },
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

export function pickResults(
  keyword: UseQueryResult<SearchResult>,
  hybrid: UseQueryResult<SearchResult>,
) {
  if (hybrid.data && !hybrid.isPlaceholderData)
    return { data: hybrid.data, kind: 'hybrid' as const }
  if (keyword.data && !keyword.isPlaceholderData)
    return { data: keyword.data, kind: 'keyword' as const }
  const stale = hybrid.data ?? keyword.data
  return stale ? { data: stale, kind: 'stale' as const } : null
}

export function searchStatus(
  embedder: EmbedderState,
  shown: ReturnType<typeof pickResults>,
  semanticFailed: boolean,
) {
  const found =
    !shown || shown.kind === 'stale'
      ? '検索中'
      : `${shown.data.hits.length}件 ${shown.kind === 'hybrid' ? 'キーワードと意味で検索' : 'キーワード一致'}`
  const semantic =
    embedder.kind === 'error' || semanticFailed
      ? '意味検索は利用できません'
      : embedder.kind !== 'ready'
        ? `意味検索を準備中 ${Math.round(embedder.kind === 'loading' ? embedder.progress : 0)}%`
        : shown?.kind !== 'hybrid'
          ? '意味検索中'
          : null
  return semantic ? `${found} / ${semantic}` : found
}
