import { describe, expect, it } from 'vitest'
import { parseFeed } from './parse.ts'

describe('フィードの解析 parseFeed', () => {
  it('RSS 2.0 の item を解析し、本文は description より content:encoded を優先する', () => {
    const result = parseFeed(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>ぷらすのブログ</title>
    <link>https://blog.p1ass.com</link>
    <atom:link href="https://blog.p1ass.com/index.xml" rel="self" type="application/rss+xml"/>
    <item>
      <title>Go &amp; TypeScript</title>
      <link>https://blog.p1ass.com/posts/a</link>
      <guid isPermaLink="false">post-a</guid>
      <pubDate>Sat, 15 Nov 2026 12:00:00 +0900</pubDate>
      <dc:creator>p1ass</dc:creator>
      <description>要約</description>
      <content:encoded><![CDATA[<p>本文&nbsp;です</p>]]></content:encoded>
    </item>
    <item>
      <title>guid なし</title>
      <link>https://blog.p1ass.com/posts/b</link>
      <description>&lt;p&gt;escaped&lt;/p&gt;</description>
    </item>
  </channel>
</rss>`)

    expect(result).toEqual({
      ok: true,
      feed: {
        title: 'ぷらすのブログ',
        siteUrl: 'https://blog.p1ass.com',
        entries: [
          {
            guid: 'post-a',
            url: 'https://blog.p1ass.com/posts/a',
            title: 'Go & TypeScript',
            author: 'p1ass',
            publishedAt: Date.UTC(2026, 10, 15, 3, 0, 0),
            contentHtml: '<p>本文&nbsp;です</p>',
          },
          {
            guid: 'https://blog.p1ass.com/posts/b',
            url: 'https://blog.p1ass.com/posts/b',
            title: 'guid なし',
            author: null,
            publishedAt: null,
            contentHtml: '<p>escaped</p>',
          },
        ],
      },
    })
  })

  it('RSS 1.0 (RDF) の item を dc:date の日時付きで解析する', () => {
    const result = parseFeed(`<?xml version="1.0" encoding="utf-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel rdf:about="https://example.blog.jp/index.rdf">
    <title>村越誠の投資資本主義</title>
    <link>https://example.blog.jp/</link>
  </channel>
  <item rdf:about="https://example.blog.jp/archives/1.html">
    <title>一つ目</title>
    <link>https://example.blog.jp/archives/1.html</link>
    <description>概要</description>
    <dc:creator>村越</dc:creator>
    <dc:date>2026-11-14T09:30:00+09:00</dc:date>
  </item>
</rdf:RDF>`)

    expect(result).toEqual({
      ok: true,
      feed: {
        title: '村越誠の投資資本主義',
        siteUrl: 'https://example.blog.jp/',
        entries: [
          {
            guid: 'https://example.blog.jp/archives/1.html',
            url: 'https://example.blog.jp/archives/1.html',
            title: '一つ目',
            author: '村越',
            publishedAt: Date.UTC(2026, 10, 14, 0, 30, 0),
            contentHtml: '概要',
          },
        ],
      },
    })
  })

  it('Bing ニュースの転送 URL は、取得のたびに変わる値を含まない元記事の URL にして記事の識別にも使う', () => {
    const result =
      parseFeed(`<rss version="2.0"><channel><title>BingNews</title>
<item><title>Leaning Bull-ai-sh</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;tid=6b33cd784fc6&amp;url=https%3a%2f%2fwww.example.com%2fnews%2fleaning%2f&amp;c=4221&amp;mkt=ja-jp</link></item>
</channel></rss>`)

    expect(result).toMatchObject({
      feed: {
        entries: [
          {
            guid: 'https://www.example.com/news/leaning/',
            url: 'https://www.example.com/news/leaning/',
          },
        ],
      },
    })
  })

  it('Atom の entry を alternate のリンクと HTML の本文付きで解析する', () => {
    const result = parseFeed(`<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>The Go Blog</title>
  <link rel="self" href="https://go.dev/blog/feed.atom"/>
  <link rel="alternate" href="https://go.dev/blog/"/>
  <entry>
    <title>Go 1.30 is released</title>
    <id>tag:blog.golang.org,2013:blog.golang.org/go1.30</id>
    <link rel="alternate" href="https://go.dev/blog/go1.30"/>
    <published>2026-08-12T00:00:00Z</published>
    <updated>2026-08-13T00:00:00Z</updated>
    <author><name>Go Team</name></author>
    <summary>short</summary>
    <content type="html">&lt;p&gt;Hello&lt;/p&gt;</content>
  </entry>
  <entry>
    <title type="xhtml">xhtml</title>
    <id>urn:x</id>
    <link href="https://example.com/x"/>
    <updated>2026-08-01T00:00:00Z</updated>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>inline <b>bold</b></p></div></content>
  </entry>
  <entry>
    <title>plain</title>
    <id>urn:y</id>
    <summary>1 &lt; 2</summary>
  </entry>
</feed>`)

    expect(result).toEqual({
      ok: true,
      feed: {
        title: 'The Go Blog',
        siteUrl: 'https://go.dev/blog/',
        entries: [
          {
            guid: 'tag:blog.golang.org,2013:blog.golang.org/go1.30',
            url: 'https://go.dev/blog/go1.30',
            title: 'Go 1.30 is released',
            author: 'Go Team',
            publishedAt: Date.UTC(2026, 7, 12),
            contentHtml: '<p>Hello</p>',
          },
          {
            guid: 'urn:x',
            url: 'https://example.com/x',
            title: 'xhtml',
            author: null,
            publishedAt: Date.UTC(2026, 7, 1),
            contentHtml: '<p>inline <b>bold</b></p>',
          },
          {
            guid: 'urn:y',
            url: null,
            title: 'plain',
            author: null,
            publishedAt: null,
            contentHtml: '1 &lt; 2',
          },
        ],
      },
    })
  })

  it.each([
    ['HTML のページ', '<html><body>404</body></html>'],
    ['空の本文', ''],
  ])('%s はフィードではないので失敗を返す', (_, body) => {
    expect(parseFeed(body)).toMatchObject({ ok: false })
  })
})
