import { describe, expect, it } from 'vitest'
import { sanitizeHtml } from './sanitize.ts'

const entryUrl = 'https://blog.example.com/posts/42'

async function render(html: string) {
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
    const body = await render(html)

    expect(body.querySelector(forbidden)).toBeNull()
    expect(body.textContent).toContain('本文')
  })

  it('resolves relative URLs against the entry and opens links in a new tab without leaking the reader', async () => {
    const body = await render(
      '<a href="../about">about</a><img src="img/photo.png" alt="photo">',
    )

    const link = body.querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://blog.example.com/about')
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    const img = body.querySelector('img')
    expect(img?.getAttribute('src')).toBe(
      'https://blog.example.com/posts/img/photo.png',
    )
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it('drops tracking pixels and keeps real images', async () => {
    const body = await render(
      [
        '<img src="https://cdn.example.com/1x1.gif" width="1" height="1">',
        '<img src="https://cdn.example.com/beacon.gif" height="0">',
        '<img src="https://feeds.feedburner.com/~r/blog/~4/abc">',
        '<img src="https://www.facebook.com/tr?id=1">',
        '<img src="https://cdn.example.com/figure.png" width="640">',
      ].join(''),
    )

    expect(
      [...body.querySelectorAll('img')].map(img => img.getAttribute('src')),
    ).toEqual(['https://cdn.example.com/figure.png'])
  })

  it('removes an image once it fails to load so no broken icon is left', async () => {
    const body = await render(
      '<p>本文</p><img src="https://cdn.example.com/gone.png">',
    )

    body.querySelector('img')?.dispatchEvent(new Event('error'))

    expect(body.querySelector('img')).toBeNull()
  })
})
