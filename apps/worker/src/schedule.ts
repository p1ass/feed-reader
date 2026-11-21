import type { FetchStatus } from '@feed-reader/shared/crawl'
import type { ParsedFeed } from './feed/parse.ts'

export type FetchOutcome =
  | {
      kind: 'ok'
      feed: ParsedFeed
      etag: string | null
      lastModified: string | null
      movedTo: string | null
    }
  | {
      kind: 'not-modified'
      etag: string | null
      lastModified: string | null
      movedTo: string | null
    }
  | { kind: 'http-error'; status: number; retryAfterSec: number | null }
  | { kind: 'network-error'; message: string }
  | { kind: 'parse-error'; message: string }
  | { kind: 'robots-disallowed' }

export type FetchState = {
  etag: string | null
  lastModified: string | null
  intervalSec: number
  errorCount: number
}

export type ScheduledState = FetchState & {
  status: FetchStatus
  lastError: string | null
  nextFetchAt: number
}

export const MIN_INTERVAL_SEC = 15 * 60
export const MAX_INTERVAL_SEC = 24 * 60 * 60
export const MAX_CADENCE_SEC = 6 * 60 * 60
const CADENCE_SAMPLE = 10

export function schedule(
  prev: FetchState,
  outcome: FetchOutcome,
  now: number,
): ScheduledState {
  switch (outcome.kind) {
    case 'ok': {
      const intervalSec =
        cadenceIntervalSec(
          outcome.feed.entries.map(e => e.publishedAt),
          now,
        ) ?? prev.intervalSec
      return {
        etag: outcome.etag,
        lastModified: outcome.lastModified,
        intervalSec,
        errorCount: 0,
        status: 'ok',
        lastError: null,
        nextFetchAt: now + intervalSec * 1000,
      }
    }
    case 'not-modified':
      return {
        ...prev,
        etag: outcome.etag ?? prev.etag,
        lastModified: outcome.lastModified ?? prev.lastModified,
        errorCount: 0,
        status: 'not-modified',
        lastError: null,
        nextFetchAt: now + prev.intervalSec * 1000,
      }
    case 'http-error':
      return failed(
        prev,
        outcome.kind,
        `HTTP ${outcome.status}`,
        now,
        outcome.retryAfterSec,
      )
    case 'network-error':
    case 'parse-error':
      return failed(prev, outcome.kind, outcome.message, now, null)
    case 'robots-disallowed':
      return {
        ...prev,
        errorCount: prev.errorCount + 1,
        status: outcome.kind,
        lastError: 'robots.txt disallows the feed URL',
        nextFetchAt: now + MAX_INTERVAL_SEC * 1000,
      }
  }
}

function failed(
  prev: FetchState,
  status: FetchStatus,
  lastError: string,
  now: number,
  retryAfterSec: number | null,
): ScheduledState {
  const errorCount = prev.errorCount + 1
  const backoffSec = Math.min(
    MIN_INTERVAL_SEC * 2 ** (errorCount - 1),
    MAX_INTERVAL_SEC,
  )
  return {
    ...prev,
    errorCount,
    status,
    lastError,
    nextFetchAt: now + Math.max(backoffSec, retryAfterSec ?? 0) * 1000,
  }
}

export function cadenceIntervalSec(
  publishedAt: (number | null)[],
  now: number,
): number | null {
  const recent = publishedAt
    .filter((t): t is number => t !== null && t <= now)
    .sort((a, b) => b - a)
    .slice(0, CADENCE_SAMPLE)
  const oldest = recent.at(-1)
  if (oldest === undefined) return null
  const averageGapSec = (now - oldest) / recent.length / 1000
  return Math.round(
    Math.min(Math.max(averageGapSec, MIN_INTERVAL_SEC), MAX_CADENCE_SEC),
  )
}

export function parseRetryAfter(header: string | null, now: number) {
  if (!header) return null
  if (/^\d+$/.test(header.trim())) return Number(header.trim())
  const at = Date.parse(header)
  return Number.isNaN(at) ? null : Math.max(0, Math.ceil((at - now) / 1000))
}
