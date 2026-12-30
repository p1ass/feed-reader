import { describe, expect, it } from 'vitest'
import { parsePage } from './page.ts'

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

  it('記事の一覧がないページは解析の失敗とする', () => {
    expect(
      parsePage(
        '<main><p>準備中です</p><a href="/contact">お問い合わせはこちら</a></main>',
        'https://empty.example/news',
      ),
    ).toEqual({ ok: false, message: 'no repeated article links' })
  })
})
