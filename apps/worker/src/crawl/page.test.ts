import { describe, expect, it } from 'vitest'
import { parsePage, parseRenderedPage } from './page.ts'

describe('フィードのないページの解析 parsePage', () => {
  it('繰り返される記事のカードから、記事の URL とタイトルと日付を抽出する', () => {
    const result = parsePage(
      `<html><head><title>米国 | 調査</title></head><body>
<main><ul>
<li><a href="/report/3.html"><p class="title">2027年の米国経済見通し</p><p class="text">景気は減速するものの物価は安定し、持続可能な成長を目指す</p><p class="date">2026年12月24日</p></a></li>
<li><a href="/report/2.html"><p class="title">金融政策モニター</p><p class="text">政策委員の入れ替えと利上げ局面からの転換を解説する</p><p class="date">2026年12月22日</p></a></li>
<li><a href="/report/1.html"><p class="title">州会社法の改正案</p><p class="text">株主提案の規則の廃止を見据えた新しい制度の案を解説する</p><p class="date">2026年12月16日</p></a></li>
</ul></main></body></html>`,
      'https://research.example/usa/index.html',
    )

    expect(result).toEqual({
      ok: true,
      feed: {
        title: '米国 | 調査',
        siteUrl: 'https://research.example/usa/index.html',
        entries: [
          {
            guid: 'https://research.example/report/3.html',
            url: 'https://research.example/report/3.html',
            title: '2027年の米国経済見通し',
            author: null,
            publishedAt: Date.UTC(2026, 11, 24),
            contentHtml: null,
          },
          {
            guid: 'https://research.example/report/2.html',
            url: 'https://research.example/report/2.html',
            title: '金融政策モニター',
            author: null,
            publishedAt: Date.UTC(2026, 11, 22),
            contentHtml: null,
          },
          {
            guid: 'https://research.example/report/1.html',
            url: 'https://research.example/report/1.html',
            title: '州会社法の改正案',
            author: null,
            publishedAt: Date.UTC(2026, 11, 16),
            contentHtml: null,
          },
        ],
      },
    })
  })

  it('リンクの文言が「Read」だけのカードでは、カードの中の題名をタイトルにする', () => {
    const result = parsePage(
      `<main>
<div><span class="itemTitle">The Elephant in the Market</span><p>A long summary of the first article</p><a href="/library/elephant">Read</a></div>
<div><span class="itemTitle">The Concentration Game</span><p>A long summary of the second article</p><a href="/library/game">Read</a></div>
<div><span class="itemTitle">Worth Its Weight?</span><p>A long summary of the third article</p><a href="/library/weight">Read</a></div>
</main>`,
      'https://fund.example/library',
    )

    expect(result).toMatchObject({
      feed: {
        entries: [
          { title: 'The Elephant in the Market' },
          { title: 'The Concentration Game' },
          { title: 'Worth Its Weight?' },
        ],
      },
    })
  })

  it('どのカードにも共通する著者名は、記事の題名より長くてもタイトルにしない', () => {
    const result = parsePage(
      `<main>
<a href="/p/3"><span>Nov 18, 2026</span><span>Example Capital Research</span><span>When Bonds Fall</span></a>
<a href="/p/2"><span>Sep 30, 2026</span><span>Example Capital Research</span><span>Paid for Presence</span></a>
<a href="/p/1"><span>Jun 17, 2026</span><span>Example Capital Research</span><span>Chasing Trends</span></a>
</main>`,
      'https://capital.example/quarterlys',
    )

    expect(result).toMatchObject({
      feed: {
        entries: [
          { title: 'When Bonds Fall', publishedAt: Date.UTC(2026, 10, 18) },
          { title: 'Paid for Presence', publishedAt: Date.UTC(2026, 8, 30) },
          { title: 'Chasing Trends', publishedAt: Date.UTC(2026, 5, 17) },
        ],
      },
    })
  })

  it('ヘッダーのリンクが記事より多くても、記事のほうを抽出する', () => {
    const result = parsePage(
      `<header><a href="/company">会社案内のページ</a><a href="/access">交通案内のページ</a><a href="/recruit">採用情報のページ</a><a href="/contact">問い合わせのページ</a></header>
<main><p><a href="/r/3">三番目に公開した記事</a></p><p><a href="/r/2">二番目に公開した記事</a></p><p><a href="/r/1">最初に公開した記事</a></p></main>`,
      'https://research.example/news',
    )

    expect(result).toMatchObject({
      feed: {
        entries: [
          { url: 'https://research.example/r/3' },
          { url: 'https://research.example/r/2' },
          { url: 'https://research.example/r/1' },
        ],
      },
    })
  })

  it('「2026年10-12月期」のような期間は日付とみなさず、カードの公開日を使う', () => {
    const result = parsePage(
      `<main><ul>
<li><a href="/r/3"><h3>今後の市場見通しと投資戦略</h3><p>2026年10-12月期の資料で解説します</p><p>2026/11/12</p></a></li>
<li><a href="/r/2"><h3>日本株式の今後の見通し</h3><p>2026年10-12月期の資料で解説します</p><p>2026/11/06</p></a></li>
<li><a href="/r/1"><h3>米国の中間選挙の歴史</h3><p>2026年10-12月期の資料で解説します</p></a></li>
</ul></main>`,
      'https://research.example/',
    )

    expect(result).toMatchObject({
      feed: {
        entries: [
          { publishedAt: Date.UTC(2026, 10, 12) },
          { publishedAt: Date.UTC(2026, 10, 6) },
          { publishedAt: null },
        ],
      },
    })
  })

  it('JSON では日付を持つ記事の一覧を選び、新しい順に抽出する', () => {
    const result = parsePage(
      JSON.stringify({
        headline: 'Market Insights',
        menu: [
          { title: 'ファンド', url: '/funds/' },
          { title: 'ETF', url: '/etf/' },
          { title: '会社概要', url: '/about/' },
          { title: '採用', url: '/careers/' },
        ],
        list: {
          pages: [
            {
              title: 'Guide to the Markets',
              url: '/guide/',
              description: '株式 & 債券の資料',
              sortDate: 1791972180000,
            },
            {
              title: '今後の市場見通し',
              url: '/views/08/',
              description: null,
              sortDate: 1794545460000,
            },
            { title: '米国株式', url: '/views/05/', date: '2026/11/06' },
          ],
        },
      }),
      'https://asset.example/insights/list.model.json',
    )

    expect(result).toEqual({
      ok: true,
      feed: {
        title: 'Market Insights',
        siteUrl: null,
        entries: [
          {
            guid: 'https://asset.example/views/08/#2026-11-13',
            url: 'https://asset.example/views/08/',
            title: '今後の市場見通し',
            author: null,
            publishedAt: 1794545460000,
            contentHtml: null,
          },
          {
            guid: 'https://asset.example/views/05/#2026-11-06',
            url: 'https://asset.example/views/05/',
            title: '米国株式',
            author: null,
            publishedAt: Date.UTC(2026, 10, 6),
            contentHtml: null,
          },
          {
            guid: 'https://asset.example/guide/#2026-10-14',
            url: 'https://asset.example/guide/',
            title: 'Guide to the Markets',
            author: null,
            publishedAt: 1791972180000,
            contentHtml: '<p>株式 &#38; 債券の資料</p>',
          },
        ],
      },
    })
  })

  it('日付のない項目しかない JSON は解析の失敗とする', () => {
    expect(
      parsePage(
        '[{"title":"ファンド","url":"/funds/"},{"title":"ETF","url":"/etf/"},{"title":"採用","url":"/careers/"}]',
        'https://asset.example/menu.json',
      ),
    ).toEqual({ ok: false, message: 'no dated articles in JSON' })
  })

  it('公開時期が年月だけのカードは、その月の 1 日を公開日とし、本文中の年月は使わない', () => {
    const result = parsePage(
      `<table>
<tr><td><a href="/3.pdf">An Expanding Market Universe</a></td><td>Graham Capital</td><td>Jun 2026</td></tr>
<tr><td><a href="/2.pdf">日本株式の構造変化の分析</a></td><td>Graham Capital</td><td>2025年9月</td></tr>
<tr><td><a href="/1.pdf">Commodity Performance</a></td><td>Returns since May 2013 by sector</td><td></td></tr>
</table>`,
      'https://fund.example/papers',
    )

    expect(result).toMatchObject({
      feed: {
        entries: [
          {
            title: 'An Expanding Market Universe',
            publishedAt: Date.UTC(2026, 5, 1),
          },
          {
            title: '日本株式の構造変化の分析',
            publishedAt: Date.UTC(2025, 8, 1),
          },
          { title: 'Commodity Performance', publishedAt: null },
        ],
      },
    })
  })

  it('記事の一覧がないページは解析の失敗とする', () => {
    expect(
      parsePage(
        '<main><p>準備中です</p><a href="/contact">お問い合わせはこちら</a></main>',
        'https://empty.example/news',
      ),
    ).toEqual({ ok: false, message: 'no repeated article links' })
  })
})

describe('描画したページの解析 parseRenderedPage', () => {
  it('ページと受信した HTML を別々に解析し、日付のある記事が同数なら最新の記事が新しい一覧を選ぶ', () => {
    const theme = `<ul>
<li><a href="/o/3"><h3>グローバル不動産指数</h3><p>2026.10.21</p></a></li>
<li><a href="/o/2"><h3>データセンターの建設</h3><p>2026.08.21</p></a></li>
<li><a href="/o/1"><h3>レアアースの現状と課題</h3><p>2026.02.13</p></a></li></ul>`
    const latest = `<ul>
<li><a href="/r/3"><h3>日銀の最終金利の予想</h3><p>2026.12.25</p></a></li>
<li><a href="/r/2"><h3>高値圏での推移が続く</h3><p>2026.12.23</p></a></li>
<li><a href="/r/1"><h3>為替の見通しの調整</h3><p>2026.12.22</p></a></li></ul>`

    const result = parseRenderedPage(
      {
        html: `<html><head><title>CIO レポート</title></head><body>${theme}</body></html>`,
        fragments: [theme, latest],
      },
      'https://asset.example/cio',
    )

    expect(result).toMatchObject({
      ok: true,
      feed: {
        title: 'CIO レポート',
        entries: [
          { url: 'https://asset.example/r/3' },
          { url: 'https://asset.example/r/2' },
          { url: 'https://asset.example/r/1' },
        ],
      },
    })
  })
})
