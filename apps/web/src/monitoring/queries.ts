import { queryOptions } from '@tanstack/react-query'
import { api } from './api.ts'

export const statusQuery = queryOptions({
  queryKey: ['status'],
  queryFn: api.status,
  staleTime: 60_000,
})
