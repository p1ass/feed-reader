import {
  FailingStatus,
  type FeedHealth,
  FetchStatus,
} from '@feed-reader/shared/crawl'
import type { FeedSource } from '@feed-reader/shared/subscriptions'
import { z } from 'zod'
import type { RenderPage } from './browser.ts'
import type { ParsedEntry, ParsedFeed } from './parse.ts'

export type { ParsedEntry, ParsedFeed }

export type Crawler = { userAgent: string; render: RenderPage }

export type FetchTarget = {
  url: string
  source: FeedSource
  etag: string | null
  lastModified: string | null
}

type Validators = {
  etag: string | null
  lastModified: string | null
  movedTo: string | null
}

export type FetchOutcome =
  | ({ kind: 'ok'; feed: ParsedFeed } & Validators)
  | ({ kind: 'not-modified' } & Validators)
  | { kind: 'http-error'; status: number; retryAfterSec: number | null }
  | { kind: 'network-error'; message: string }
  | { kind: 'parse-error'; message: string }

export type Delivery = {
  reached: boolean
  entries: ParsedEntry[]
  siteUrl: string | null
  movedTo: string | null
}

export function deliveryOf(outcome: FetchOutcome): Delivery {
  switch (outcome.kind) {
    case 'ok':
      return {
        reached: true,
        entries: outcome.feed.entries,
        siteUrl: outcome.feed.siteUrl,
        movedTo: outcome.movedTo,
      }
    case 'not-modified':
      return {
        reached: true,
        entries: [],
        siteUrl: null,
        movedTo: outcome.movedTo,
      }
    case 'http-error':
    case 'network-error':
    case 'parse-error':
      return { reached: false, entries: [], siteUrl: null, movedTo: null }
  }
}

export type FetchSchedule = {
  source: FeedSource
  etag: string | null
  lastModified: string | null
  intervalSec: number
  errorCount: number
}

export type ScheduledFetch = FetchSchedule & {
  status: FetchStatus
  lastError: string | null
  nextFetchAt: number
}

export const MIN_INTERVAL_SEC = 15 * 60
export const MAX_INTERVAL_SEC = 24 * 60 * 60
export const MAX_CADENCE_SEC = 6 * 60 * 60
const CADENCE_SAMPLE = 10

const SHORTEST_INTERVAL_SEC: Record<FeedSource, number> = {
  feed: MIN_INTERVAL_SEC,
  page: MIN_INTERVAL_SEC,
  'rendered-page': 6 * 60 * 60,
}

export function schedule(
  prev: FetchSchedule,
  outcome: FetchOutcome,
  now: number,
): ScheduledFetch {
  switch (outcome.kind) {
    case 'ok': {
      const intervalSec = Math.max(
        cadenceIntervalSec(
          outcome.feed.entries.map(e => e.publishedAt),
          now,
        ) ?? prev.intervalSec,
        SHORTEST_INTERVAL_SEC[prev.source],
      )
      return {
        source: prev.source,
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
  }
}

function failed(
  prev: FetchSchedule,
  status: FetchStatus,
  lastError: string,
  now: number,
  retryAfterSec: number | null,
): ScheduledFetch {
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
    nextFetchAt:
      now +
      Math.max(
        backoffSec,
        retryAfterSec ?? 0,
        SHORTEST_INTERVAL_SEC[prev.source],
      ) *
        1000,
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

const FAILING_AFTER = {
  'http-error': 3,
  'network-error': 3,
  'parse-error': 3,
} as const satisfies Record<FailingStatus, number>

export const HEALTH_COLUMNS =
  'last_fetch_status, error_count, last_error, last_success_at'

export const FeedHealthRow = z
  .object({
    last_fetch_status: z.nullable(FetchStatus),
    error_count: z.number().int(),
    last_error: z.string().nullable(),
    last_success_at: z.number().int().nullable(),
  })
  .transform((row): FeedHealth => {
    const status = FailingStatus.safeParse(row.last_fetch_status)
    if (!status.success || row.error_count < FAILING_AFTER[status.data]) {
      return { kind: 'ok' }
    }
    return {
      kind: 'failing',
      status: status.data,
      errorCount: row.error_count,
      lastError: row.last_error,
      lastSuccessAt: row.last_success_at,
    }
  })
