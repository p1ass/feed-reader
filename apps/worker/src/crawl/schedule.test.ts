import { describe, expect, it } from 'vitest'
import { type FetchOutcome, parseRetryAfter, schedule } from './model.ts'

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
    movedTo: null,
  }
}

describe('次の取得時刻の決定 schedule', () => {
  it('2 時間ごとに投稿するフィードはおよそ 2 時間ごとに取得する', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount: 0,
      },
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

  it('取得に成功すると新しい ETag と Last-Modified を保存してエラーをクリアする', () => {
    const next = schedule(
      {
        source: 'feed',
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
        movedTo: null,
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

  it('連続して投稿するフィードでも 15 分より短い間隔では取得しない', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount: 0,
      },
      okWithPostsAt([
        Date.UTC(2026, 10, 15, 11, 59),
        Date.UTC(2026, 10, 15, 11, 58),
        Date.UTC(2026, 10, 15, 11, 57),
      ]),
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 12, 15))
  })

  it('更新が停止したフィードでも 6 時間に 1 回は取得する', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount: 0,
      },
      okWithPostsAt([Date.UTC(2026, 0, 19, 12)]),
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 18))
  })

  it('過去の公開日時を持つ記事がなければ前回の間隔を保持する', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount: 0,
      },
      okWithPostsAt([null, Date.UTC(2026, 10, 16, 12)]),
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 13))
  })

  it('304 なら ETag と Last-Modified と間隔を保持し、エラーをクリアする', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: '"old"',
        lastModified: 'Fri, 14 Nov 2026 00:00:00 GMT',
        intervalSec: 3600,
        errorCount: 3,
      },
      { kind: 'not-modified', etag: null, lastModified: null, movedTo: null },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next).toEqual({
      source: 'feed',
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
    ['1 回目のエラーなら 15 分後に', 0, Date.UTC(2026, 10, 15, 12, 15)],
    ['2 回目のエラーなら 30 分後に', 1, Date.UTC(2026, 10, 15, 12, 30)],
    ['3 回目のエラーなら 1 時間後に', 2, Date.UTC(2026, 10, 15, 13)],
    ['7 回目のエラーなら 16 時間後に', 6, Date.UTC(2026, 10, 16, 4)],
    ['8 回目のエラーなら上限の 24 時間後に', 7, Date.UTC(2026, 10, 16, 12)],
    ['9 回目のエラーでも 24 時間後に', 8, Date.UTC(2026, 10, 16, 12)],
  ])('%s再取得する', (_, errorCount, nextFetchAt) => {
    const next = schedule(
      {
        source: 'feed',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount,
      },
      { kind: 'network-error', message: 'timeout' },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(nextFetchAt)
  })

  it('取得に失敗するとエラーを記録し、ETag は保持する', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: '"old"',
        lastModified: null,
        intervalSec: 3600,
        errorCount: 2,
      },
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

  it('HTTP エラーで失敗するとステータスコードをエラーとして記録する', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount: 0,
      },
      { kind: 'http-error', status: 429, retryAfterSec: null },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next).toMatchObject({
      status: 'http-error',
      lastError: 'HTTP 429',
      errorCount: 1,
    })
  })

  it('Retry-After がバックオフより長ければ Retry-After の時間だけ待機する', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount: 0,
      },
      { kind: 'http-error', status: 429, retryAfterSec: 7200 },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 14))
  })

  it('Retry-After がバックオフより短ければバックオフの時間だけ待機する', () => {
    const next = schedule(
      {
        source: 'feed',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount: 0,
      },
      { kind: 'http-error', status: 503, retryAfterSec: 10 },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 12, 15))
  })
  it('ブラウザで描画するページは、頻繁に更新されていても 6 時間に 1 回だけ取得する', () => {
    const next = schedule(
      {
        source: 'rendered-page',
        etag: null,
        lastModified: null,
        intervalSec: 3600,
        errorCount: 0,
      },
      okWithPostsAt([Date.UTC(2026, 10, 15, 11), Date.UTC(2026, 10, 15, 10)]),
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 18))
  })

  it('ブラウザで描画するページは、失敗した直後も 6 時間後まで再取得しない', () => {
    const next = schedule(
      {
        source: 'rendered-page',
        etag: null,
        lastModified: null,
        intervalSec: 21600,
        errorCount: 0,
      },
      { kind: 'network-error', message: 'timeout' },
      Date.UTC(2026, 10, 15, 12),
    )

    expect(next.nextFetchAt).toBe(Date.UTC(2026, 10, 15, 18))
  })
})

describe('Retry-After の解析 parseRetryAfter', () => {
  it.each([
    ['Retry-After の秒数はそのまま待機秒数になる', '120', 120],
    [
      'Retry-After の HTTP 日付は現在からの秒数になる',
      'Sun, 15 Nov 2026 12:01:30 GMT',
      90,
    ],
    ['解釈できない Retry-After は null になる', 'soon', null],
    ['Retry-After がなければ null になる', null, null],
  ])('%s', (_, header, seconds) => {
    expect(parseRetryAfter(header, Date.UTC(2026, 10, 15, 12))).toBe(seconds)
  })
})
