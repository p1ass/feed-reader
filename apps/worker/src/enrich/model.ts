import type { CompleteRequest, FailRequest } from '@feed-reader/shared/enrich'
import { displayedBody, type EntryBodies } from '@feed-reader/shared/entries'
import { derivePreview, PREVIEW_VERSION } from '../previews/model.ts'

export type EnrichStatus =
  | { state: 'pending'; attempts: number }
  | { state: 'leased'; attempts: number; leaseUntil: number }
  | { state: 'done'; attempts: number; enrichedAt: number }
  | { state: 'failed'; attempts: number }

export type EnrichEvent =
  | { kind: 'lease'; now: number; leaseMs: number }
  | { kind: 'complete'; now: number }
  | { kind: 'fail'; now: number }

export type EnrichReport =
  | { kind: 'complete'; request: CompleteRequest }
  | { kind: 'fail'; request: FailRequest }

export const MAX_ATTEMPTS = 5
export const LEASE_MS = 30 * 60 * 1000

export const LEASABLE_SQL =
  "(enrich_state = 'pending' OR (enrich_state = 'leased' AND lease_until <= ?))"

export function transition(
  status: EnrichStatus,
  event: EnrichEvent,
): EnrichStatus | null {
  switch (event.kind) {
    case 'lease':
      if (!isLeasable(status, event.now)) return null
      return {
        state: 'leased',
        attempts: status.attempts,
        leaseUntil: event.now + event.leaseMs,
      }
    case 'complete':
      return {
        state: 'done',
        attempts: status.attempts,
        enrichedAt: status.state === 'done' ? status.enrichedAt : event.now,
      }
    case 'fail': {
      if (status.state !== 'leased') return null
      const attempts = status.attempts + 1
      return attempts < MAX_ATTEMPTS
        ? { state: 'pending', attempts }
        : { state: 'failed', attempts }
    }
  }
}

function isLeasable(status: EnrichStatus, now: number): boolean {
  return (
    status.state === 'pending' ||
    (status.state === 'leased' && status.leaseUntil <= now)
  )
}

export type StoredEnrichment = EntryBodies & {
  published_at: number | null
  title_ja: string | null
  summary: string | null
  base: string | null
}

export type EnrichColumns = Record<string, string | number | null>

export function reportedColumns(
  report: EnrichReport,
  stored: StoredEnrichment,
): EnrichColumns {
  switch (report.kind) {
    case 'complete': {
      const { request } = report
      const bodies: EntryBodies = {
        content_html: stored.content_html,
        fulltext_html: request.fulltext_html ?? stored.fulltext_html,
        content_ja_html: request.content_ja_html ?? stored.content_ja_html,
      }
      const preview = derivePreview(displayedBody(bodies), stored.base)
      return {
        published_at: stored.published_at ?? request.published_at ?? null,
        fulltext_html: bodies.fulltext_html,
        lang: request.lang,
        title_ja: request.title_ja ?? stored.title_ja,
        content_ja_html: bodies.content_ja_html,
        summary: request.summary ?? stored.summary,
        enrich_error: null,
        excerpt: preview.excerpt,
        thumbnail_url: preview.thumbnail_url,
        preview_version: PREVIEW_VERSION,
      }
    }
    case 'fail':
      return { enrich_error: report.request.error }
  }
}
