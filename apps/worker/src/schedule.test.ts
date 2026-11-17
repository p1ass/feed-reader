import { describe, expect, it } from 'vitest'
import { type FetchOutcome, parseRetryAfter, schedule } from './schedule.ts'

function okWithPostsAt(publishedAt: (number | null)[]): FetchOutcome {
  return {
    kind: 'ok',
    feed: {
      title: null,
      siteUrl: null,
      entries: publishedAt.map(t => ({
        guid: String(t),
        url: null,
        title: null,
        author: null,
        publishedAt: t,
        contentHtml: null,
      })),
    },
    etag: null,
    lastModified: null,
  }
}

describe('schedule', () => {
  it('polls a feed that posts every two hours about every two hours', () => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount: 0 },
      okWithPostsAt([
        Date.UTC(2026, 10, 15, 10),
        Date.UTC(2026, 10, 15, 8),
        Date.UTC(2026, 10, 15, 6),
        Date.UTC(2026, 10, 15, 4),
      ]),
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next).toMatchObject({
      intervalSec: 7200,
      nextFetchAt: Date.UTC(2026, 10, 15, 14),
    })
  })

  it('stores the new validators and clears errors after a successful fetch', () => {
    const next = schedule(
      {
        etag: '"old"',
        lastModified: 'Fri, 14 Nov 2026 00:00:00 GMT',
        intervalSec: 3600,
        errorCount: 3,
      },
      {
        kind: 'ok',
        feed: { title: null, siteUrl: null, entries: [] },
        etag: '"new"',
        lastModified: null,
      },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next).toMatchObject({
      etag: '"new"',
      lastModified: null,
      status: 'ok',
      errorCount: 0,
      lastError: null,
    })
  })

  it('polls a bursty feed no sooner than every 15 minutes', () => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount: 0 },
      okWithPostsAt([
        Date.UTC(2026, 10, 15, 11, 59),
        Date.UTC(2026, 10, 15, 11, 58),
        Date.UTC(2026, 10, 15, 11, 57),
      ]),
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 12, 15))
  })

  it('polls a dormant feed at least every 6 hours', () => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount: 0 },
      okWithPostsAt([Date.UTC(2026, 0, 19, 12)]),
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 18))
  })

  it('keeps the previous interval when no entry has a past publish date', () => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount: 0 },
      okWithPostsAt([null, Date.UTC(2026, 10, 16, 12)]),
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 13))
  })

  it('keeps validators and interval on 304 and clears errors', () => {
    const next = schedule(
      {
        etag: '"old"',
        lastModified: 'Fri, 14 Nov 2026 00:00:00 GMT',
        intervalSec: 3600,
        errorCount: 3,
      },
      { kind: 'not-modified', etag: null, lastModified: null },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next).toEqual({
      etag: '"old"',
      lastModified: 'Fri, 14 Nov 2026 00:00:00 GMT',
      intervalSec: 3600,
      errorCount: 0,
      status: 'not-modified',
      lastError: null,
      nextFetchAt: Date.UTC(2026, 10, 15, 13),
    })
  })

  it.each([
    ['15 minutes after the 1st error', 0, Date.UTC(2026, 10, 15, 12, 15)],
    ['30 minutes after the 2nd error', 1, Date.UTC(2026, 10, 15, 12, 30)],
    ['1 hour after the 3rd error', 2, Date.UTC(2026, 10, 15, 13)],
    ['16 hours after the 7th error', 6, Date.UTC(2026, 10, 16, 4)],
    ['24 hours after the 8th error', 7, Date.UTC(2026, 10, 16, 12)],
    ['still 24 hours after the 9th error', 8, Date.UTC(2026, 10, 16, 12)],
  ])('retries %s', (_, errorCount, nextFetchAt) => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount },
      { kind: 'network-error', message: 'timeout' },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(nextFetchAt)
  })

  it('records the error and keeps the validators when a fetch fails', () => {
    const next = schedule(
      { etag: '"old"', lastModified: null, intervalSec: 3600, errorCount: 2 },
      { kind: 'network-error', message: 'timeout' },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next).toMatchObject({
      etag: '"old"',
      errorCount: 3,
      status: 'network-error',
      lastError: 'timeout',
    })
  })

  it('records the HTTP status of a failed fetch as the error', () => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount: 0 },
      { kind: 'http-error', status: 429, retryAfterSec: null },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next).toMatchObject({
      status: 'http-error',
      lastError: 'HTTP 429',
      errorCount: 1,
    })
  })

  it('waits as long as Retry-After asks when that is longer than the backoff', () => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount: 0 },
      { kind: 'http-error', status: 429, retryAfterSec: 7200 },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 14))
  })

  it('keeps the backoff when Retry-After asks for less', () => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount: 0 },
      { kind: 'http-error', status: 503, retryAfterSec: 10 },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 12, 15))
  })

  it('rechecks a feed blocked by robots.txt once a day', () => {
    const next = schedule(
      { etag: null, lastModified: null, intervalSec: 3600, errorCount: 0 },
      { kind: 'robots-disallowed' },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next).toMatchObject({
      status: 'robots-disallowed',
      nextFetchAt: Date.UTC(2026, 10, 16, 12),
    })
  })
})

describe('parseRetryAfter', () => {
  it.each([
    ['delta seconds', '120', 120],
    ['an HTTP date', 'Sun, 15 Nov 2026 12:01:30 GMT', 90],
    ['an unparsable value', 'soon', null],
    ['a missing header', null, null],
  ])('reads %s', (_, header, seconds) => {
    expect(parseRetryAfter(header, Date.UTC(2026, 10, 15, 12))).toBe(seconds)
  })
})
