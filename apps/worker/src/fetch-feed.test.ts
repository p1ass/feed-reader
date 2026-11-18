import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeBody, fetchFeed } from './fetch-feed.ts'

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
        etag: null,
        lastModified: null,
      },
      {
        userAgent: 'test/1.0',
        productToken: 'test',
        robots: async () => [],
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
})
