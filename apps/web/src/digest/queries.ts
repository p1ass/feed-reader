import type { EntryId } from '@feed-reader/shared/entries'
import { queryOptions } from '@tanstack/react-query'
import { api } from './api.ts'
import type { DigestSession, FrontLayout } from './model.ts'

export const frontPageQuery = (
  session: DigestSession,
  layout: FrontLayout,
  candidates: EntryId[],
) =>
  queryOptions({
    queryKey: [
      'front-page',
      session.view,
      session.startedAt,
      session.page,
      layout.size,
    ],
    queryFn: () => api.frontPage({ ids: candidates, ...layout }),
    enabled: candidates.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  })
