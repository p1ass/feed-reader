import { describe, expect, it } from 'vitest'
import { sanitizeHtml } from './sanitize.ts'

async function render(html: string, entryUrl: string) {
  const body = document.createElement('div')
  body.append(...(await sanitizeHtml(html, entryUrl)))
  return body
}

describe('記事本文のサニタイズ', () => {
  it.each([
    ['scriptタグ', '<p>本文</p><script>alert(1)</script>', 'script'],
    [
      'iframeタグ',
      '<p>本文</p><iframe src="https://evil.example"></iframe>',
      'iframe',
    ],
    [
      'svgの中のscript',
      '<p>本文</p><svg><script>alert(1)</script></svg>',
      'svg, script',
    ],
    ['MathMLの数式', '<p>本文</p><math><mi>x</mi></math>', 'math'],
    [
      'フィッシングに使えるフォーム',
      '<p>本文</p><form action="https://evil.example"><input name="pw"></form>',
      'form, input',
    ],
    [
      'イベントハンドラ属性',
      '<p onclick="alert(1)">本文</p><img src="/a.png" onerror="alert(1)">',
      '[onclick], [onerror]',
    ],
    [
      'javascript: のリンク',
      '<p>本文</p><a href="javascript:alert(1)">click</a>',
      'a[href]',
    ],
    [
      '画面を覆えるインラインスタイル',
      '<p style="position:fixed;inset:0">本文</p>',
      '[style]',
    ],
    ['検索のショートカットを乗っ取るid', '<p id="search">本文</p>', '#search'],
    [
      'アプリのスタイルが当たってしまうclass',
      '<p class="sidebar">本文</p>',
      '[class]',
    ],
  ])('%sを取り除き、本文のテキストは残す', async (_, html, forbidden) => {
    const body = await render(html, 'https://blog.example.com/posts/42')

    expect(body.querySelector(forbidden)).toBeNull()
    expect(body.textContent).toContain('本文')
  })

  it('相対リンクを記事のURLを基準に絶対URLにする', async () => {
    const body = await render(
      '<a href="../about">about</a>',
      'https://blog.example.com/posts/42',
    )

    expect(body.querySelector('a')?.getAttribute('href')).toBe(
      'https://blog.example.com/about',
    )
  })

  it('リンクは新しいタブで開き、開いた先のページにリーダーを操作させない', async () => {
    const body = await render(
      '<a href="https://other.example/">other</a>',
      'https://blog.example.com/posts/42',
    )

    const link = body.querySelector('a')
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('相対パスの画像を記事のURLを基準に解決し、リファラーを送らずに読み込む', async () => {
    const body = await render(
      '<img src="img/photo.png" alt="photo">',
      'https://blog.example.com/posts/42',
    )

    const img = body.querySelector('img')
    expect(img?.getAttribute('src')).toBe(
      'https://blog.example.com/posts/img/photo.png',
    )
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it.each([
    [
      '1x1の画像',
      '<img src="https://cdn.example.com/1x1.gif" width="1" height="1">',
    ],
    [
      '高さ0の画像',
      '<img src="https://cdn.example.com/beacon.gif" height="0">',
    ],
    [
      'フィードのトラッカーの画像',
      '<img src="https://feeds.feedburner.com/~r/blog/~4/abc">',
    ],
    ['広告トラッカーの画像', '<img src="https://www.facebook.com/tr?id=1">'],
  ])('%sはトラッキング用とみなして取り除く', async (_, html) => {
    const body = await render(html, 'https://blog.example.com/posts/42')

    expect(body.querySelector('img')).toBeNull()
  })

  it('1ピクセルより大きい本物の画像は残す', async () => {
    const body = await render(
      '<img src="https://cdn.example.com/figure.png" width="640">',
      'https://blog.example.com/posts/42',
    )

    expect(body.querySelector('img')?.getAttribute('src')).toBe(
      'https://cdn.example.com/figure.png',
    )
  })

  it('読み込みに失敗した画像は取り除き、壊れた画像のアイコンを残さない', async () => {
    const body = await render(
      '<p>本文</p><img src="https://cdn.example.com/gone.png">',
      'https://blog.example.com/posts/42',
    )

    body.querySelector('img')?.dispatchEvent(new Event('error'))

    expect(body.querySelector('img')).toBeNull()
  })
})
