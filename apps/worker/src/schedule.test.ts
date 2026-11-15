import { describe, expect, it } from 'vitest'
import type { ParsedEntry } from './feed/parse.ts'
import { type FetchState, parseRetryAfter, schedule } from './schedule.ts'

const now = Date.UTC(2026, 10, 15, 12)
const minute = 60 * 1000
const hour = 60 * minute
const day = 24 * hour

const prev: FetchState = {
  etag: '"old"',
  lastModified: 'Fri, 14 Nov 2026 00:00:00 GMT',
  intervalSec: 3600,
  errorCount: 0,
}

function okWithPosts(publishedAt: (number | null)[]) {
  const entries: ParsedEntry[] = publishedAt.map((t, i) => ({
    guid: String(i),
    url: null,
    title: null,
    author: null,
    publishedAt: t,
    contentHtml: null,
  }))
  return {
    kind: 'ok' as const,
    feed: { title: null, siteUrl: null, entries },
    etag: '"new"',
    lastModified: null,
  }
}

describe('schedule', () => {
  it('polls a feed that posts every two hours about every two hours', () => {
    const posts = [2, 4, 6, 8].map(h => now - h * hour)
    const next = schedule(prev, okWithPosts(posts), now)
    expect(next.nextFetchAt).toBe(now + 2 * hour)
    expect(next.intervalSec).toBe(2 * 3600)
    expect(next).toMatchObject({
      etag: '"new"',
      lastModified: null,
      status: 'ok',
      errorCount: 0,
      lastError: null,
    })
  })

  it('clamps the interval between 15 minutes and 6 hours', () => {
    const burst = [1, 2, 3].map(m => now - m * minute)
    expect(schedule(prev, okWithPosts(burst), now).nextFetchAt).toBe(
      now + 15 * minute,
    )

    const dormant = [now - 300 * day]
    expect(schedule(prev, okWithPosts(dormant), now).nextFetchAt).toBe(
      now + 6 * hour,
    )
  })

  it('keeps the previous interval when no entry has a usable date', () => {
    const next = schedule(prev, okWithPosts([null, now + day]), now)
    expect(next.nextFetchAt).toBe(now + hour)
  })

  it('keeps validators and interval on 304 and clears errors', () => {
    const next = schedule(
      { ...prev, errorCount: 3 },
      { kind: 'not-modified', etag: null, lastModified: null },
      now,
    )
    expect(next).toEqual({
      ...prev,
      errorCount: 0,
      status: 'not-modified',
      lastError: null,
      nextFetchAt: now + hour,
    })
  })

  it('backs off exponentially on consecutive errors up to 24 hours', () => {
    let state: FetchState = prev
    const delays: number[] = []
    for (let i = 0; i < 9; i++) {
      const next = schedule(
        state,
        { kind: 'network-error', message: 'timeout' },
        now,
      )
      delays.push((next.nextFetchAt - now) / minute)
      state = next
    }
    expect(delays).toEqual([15, 30, 60, 120, 240, 480, 960, 1440, 1440])
    expect(state).toMatchObject({
      errorCount: 9,
      etag: prev.etag,
      status: 'network-error',
      lastError: 'timeout',
    })
  })

  it('waits at least as long as Retry-After asks', () => {
    const next = schedule(
      prev,
      { kind: 'http-error', status: 429, retryAfterSec: 7200 },
      now,
    )
    expect(next.nextFetchAt).toBe(now + 2 * hour)
    expect(next).toMatchObject({
      status: 'http-error',
      lastError: 'HTTP 429',
      errorCount: 1,
    })

    const short = schedule(
      prev,
      { kind: 'http-error', status: 503, retryAfterSec: 10 },
      now,
    )
    expect(short.nextFetchAt).toBe(now + 15 * minute)
  })

  it('rechecks a feed blocked by robots.txt once a day', () => {
    const next = schedule(prev, { kind: 'robots-disallowed' }, now)
    expect(next.nextFetchAt).toBe(now + day)
    expect(next.status).toBe('robots-disallowed')
  })
})

describe('parseRetryAfter', () => {
  it('reads delta seconds and HTTP dates', () => {
    expect(parseRetryAfter('120', now)).toBe(120)
    expect(parseRetryAfter(new Date(now + 90_000).toUTCString(), now)).toBe(90)
    expect(parseRetryAfter('soon', now)).toBeNull()
    expect(parseRetryAfter(null, now)).toBeNull()
  })
})
