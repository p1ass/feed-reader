import { describe, expect, it } from 'vitest'
import { sanitizeHtml } from './sanitize.ts'

async function render(html: string, entryUrl: string) {
  const body = document.createElement('div')
  body.append(...(await sanitizeHtml(html, entryUrl)))
  return body
}

describe('sanitizeHtml', () => {
  it.each([
    ['script tag', '<p>本文</p><script>alert(1)</script>', 'script'],
    [
      'iframe',
      '<p>本文</p><iframe src="https://evil.example"></iframe>',
      'iframe',
    ],
    [
      'script inside svg',
      '<p>本文</p><svg><script>alert(1)</script></svg>',
      'svg, script',
    ],
    ['MathML', '<p>本文</p><math><mi>x</mi></math>', 'math'],
    [
      'form that could phish',
      '<p>本文</p><form action="https://evil.example"><input name="pw"></form>',
      'form, input',
    ],
    [
      'event handler attribute',
      '<p onclick="alert(1)">本文</p><img src="/a.png" onerror="alert(1)">',
      '[onclick], [onerror]',
    ],
    [
      'javascript: link',
      '<p>本文</p><a href="javascript:alert(1)">click</a>',
      'a[href]',
    ],
    [
      'inline style that could overlay the UI',
      '<p style="position:fixed;inset:0">本文</p>',
      '[style]',
    ],
    [
      'id that would hijack the search shortcut',
      '<p id="search">本文</p>',
      '#search',
    ],
    [
      'class that would pick up app styles',
      '<p class="sidebar">本文</p>',
      '[class]',
    ],
  ])('removes %s but keeps the text', async (_, html, forbidden) => {
    const body = await render(html, 'https://blog.example.com/posts/42')

    expect(body.querySelector(forbidden)).toBeNull()
    expect(body.textContent).toContain('本文')
  })

  it('resolves a relative link against the entry URL', async () => {
    const body = await render(
      '<a href="../about">about</a>',
      'https://blog.example.com/posts/42',
    )

    expect(body.querySelector('a')?.getAttribute('href')).toBe(
      'https://blog.example.com/about',
    )
  })

  it('opens links in a new tab without giving the page access to the reader', async () => {
    const body = await render(
      '<a href="https://other.example/">other</a>',
      'https://blog.example.com/posts/42',
    )

    const link = body.querySelector('a')
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('resolves a relative image against the entry URL and loads it without a referrer', async () => {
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
      'a 1x1 image',
      '<img src="https://cdn.example.com/1x1.gif" width="1" height="1">',
    ],
    [
      'a zero-height image',
      '<img src="https://cdn.example.com/beacon.gif" height="0">',
    ],
    [
      'an image from a feed tracker',
      '<img src="https://feeds.feedburner.com/~r/blog/~4/abc">',
    ],
    [
      'an image from an ad tracker',
      '<img src="https://www.facebook.com/tr?id=1">',
    ],
  ])('drops %s as a tracking pixel', async (_, html) => {
    const body = await render(html, 'https://blog.example.com/posts/42')

    expect(body.querySelector('img')).toBeNull()
  })

  it('keeps a real image wider than a pixel', async () => {
    const body = await render(
      '<img src="https://cdn.example.com/figure.png" width="640">',
      'https://blog.example.com/posts/42',
    )

    expect(body.querySelector('img')?.getAttribute('src')).toBe(
      'https://cdn.example.com/figure.png',
    )
  })

  it('removes an image once it fails to load so no broken icon is left', async () => {
    const body = await render(
      '<p>本文</p><img src="https://cdn.example.com/gone.png">',
      'https://blog.example.com/posts/42',
    )

    body.querySelector('img')?.dispatchEvent(new Event('error'))

    expect(body.querySelector('img')).toBeNull()
  })
})
