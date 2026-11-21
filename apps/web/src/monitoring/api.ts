import { FeedHealth } from '@feed-reader/shared/crawl'
import { AppStatus, RetryEnrichResult } from '@feed-reader/shared/monitoring'
import type { FeedId } from '@feed-reader/shared/subscriptions'
import { request } from '../ui/request.ts'

export const api = {
  status: () => request(AppStatus, '/status'),
  retryEnrich: () =>
    request(RetryEnrichResult, '/status/enrich/retry', { method: 'POST' }),
  refetchFeed: (id: FeedId) =>
    request(FeedHealth, `/feeds/${id}/refetch`, { method: 'POST' }),
}
