import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeBody, fetchFeed } from './fetch.ts'

describe('フィード本文の文字コード判定 decodeBody', () => {
  it('Content-Type に charset がなければ XML 宣言の文字コードでデコードする', () => {
    const shiftJis = new Uint8Array([
      ...new TextEncoder().encode(
        '<?xml version="1.0" encoding="Shift_JIS"?><title>',
      ),
      0x93,
      0xfa,
      0x8b,
      0x4c,
      ...new TextEncoder().encode('</title>'),
    ])

    expect(decodeBody(shiftJis, 'application/xml')).toBe(
      '<?xml version="1.0" encoding="Shift_JIS"?><title>日記</title>',
    )
  })

  it('Content-Type の charset を XML 宣言より優先する', () => {
    const utf8 = new TextEncoder().encode(
      '<?xml version="1.0" encoding="Shift_JIS"?><title>日記</title>',
    )

    expect(decodeBody(utf8, 'text/xml; charset=UTF-8')).toBe(
      '<?xml version="1.0" encoding="Shift_JIS"?><title>日記</title>',
    )
  })
})

describe('フィードの取得 fetchFeed', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('リダイレクトされたフィードの相対 URL は移転先の URL を基準に解決する', async () => {
    vi.stubGlobal('fetch', async (input: URL) =>
      String(input) === 'https://old.example/feed.xml'
        ? new Response(null, {
            status: 301,
            headers: { Location: 'https://new.example/blog/feed.xml' },
          })
        : new Response(
            `<feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title>
<entry><id>p1</id><title>相対</title><link href="post/1" rel="alternate"/></entry></feed>`,
          ),
    )

    const outcome = await fetchFeed(
      {
        url: 'https://old.example/feed.xml',
        source: 'feed',
        etag: null,
        lastModified: null,
      },
      {
        userAgent: 'test/1.0',
        render: async () => {
          throw new Error('描画は不要')
        },
      },
      () => 0,
    )

    expect(outcome).toMatchObject({
      kind: 'ok',
      movedTo: 'https://new.example/blog/feed.xml',
      feed: { entries: [{ url: 'https://new.example/blog/post/1' }] },
    })
  })

  it('リダイレクトが上限の 5 回を超えると接続の失敗とする', async () => {
    vi.stubGlobal(
      'fetch',
      async (input: URL) =>
        new Response(null, {
          status: 301,
          headers: {
            Location:
              String(input) === 'https://a.example/feed'
                ? 'https://a.example/loop'
                : 'https://a.example/feed',
          },
        }),
    )

    const outcome = await fetchFeed(
      {
        url: 'https://a.example/feed',
        source: 'feed',
        etag: null,
        lastModified: null,
      },
      {
        userAgent: 'test/1.0',
        render: async () => {
          throw new Error('描画は不要')
        },
      },
      () => 0,
    )

    expect(outcome).toEqual({
      kind: 'network-error',
      message: 'more than 5 redirects from https://a.example/feed',
    })
  })

  it('相対パスで配信された記事の URL はフィードの URL を基準に絶対 URL へ変換する', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          `<feed xmlns="http://www.w3.org/2005/Atom"><title>Blog</title><link href="/" rel="alternate"/>
<entry><id>/post/</id><title>相対</title><link href="/post/" rel="alternate"/></entry>
<entry><id>abs</id><title>絶対</title><link href="https://other.example/abs" rel="alternate"/></entry></feed>`,
        ),
    )

    const outcome = await fetchFeed(
      {
        url: 'https://blog.example.com/feed.xml',
        source: 'feed',
        etag: null,
        lastModified: null,
      },
      {
        userAgent: 'test/1.0',
        render: async () => {
          throw new Error('描画は不要')
        },
      },
      () => 0,
    )

    expect(outcome).toMatchObject({
      kind: 'ok',
      feed: {
        siteUrl: 'https://blog.example.com/',
        entries: [
          { url: 'https://blog.example.com/post/' },
          { url: 'https://other.example/abs' },
        ],
      },
    })
  })

  it('ブラウザを起動できなければ、接続の失敗とする', async () => {
    const outcome = await fetchFeed(
      {
        url: 'https://asset.example/weekly/',
        source: 'rendered-page',
        etag: null,
        lastModified: null,
      },
      {
        userAgent: 'test/1.0',
        render: async () => {
          throw new Error('Unable to create new browser')
        },
      },
      () => 0,
    )

    expect(outcome).toEqual({
      kind: 'network-error',
      message: 'Unable to create new browser',
    })
  })
})
