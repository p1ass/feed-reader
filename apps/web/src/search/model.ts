import type { SearchResult } from '@feed-reader/shared/search'
import type { UseQueryResult } from '@tanstack/react-query'
import type { EmbedderState } from './embedder.ts'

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
