import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

function openArticle(article: { url: string; titleJa: string }) {
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/tree')
      return Response.json({
        folders: [],
        unfiled: [],
        unread: 0,
        starred: 0,
        liked: 0,
      })
    if (path.startsWith('/api/entries?'))
      return Response.json({ entries: [], next: null, as_of: 0 })
    if (path === '/api/entries/7/similar')
      return Response.json({ related: [], duplicates: [] })
    if (path === '/api/entries/7')
      return Response.json({
        id: 7,
        feed_id: 10,
        feed_title: 'Example Blog',
        url: article.url,
        title: 'English title',
        title_ja: article.titleJa,
        excerpt: null,
        thumbnail_url: null,
        sort_at: 1_767_225_600_000,
        read: true,
        starred: false,
        liked: false,
        author: null,
        site_url: null,
        content_html: '<p>body</p>',
        fulltext_html: null,
        content_ja_html: null,
      })
    throw new Error(`unexpected request ${path}`)
  })
  history.replaceState(null, '', '/all/entries/7')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('記事の共有', () => {
  it('共有メニューの各サービスへのリンクに、日本語のタイトルと元記事の URL をエンコードして渡す', async () => {
    openArticle({
      url: 'https://example.com/posts/1?ref=feed&lang=ja',
      titleJa: 'R&D チームの 入門',
    })

    const actions = within(
      await screen.findByRole('region', { name: '記事の操作' }),
    )

    expect(
      actions
        .getByRole('link', { name: 'X', hidden: true })
        .getAttribute('href'),
    ).toBe(
      'https://x.com/intent/post?text=R%26D%20%E3%83%81%E3%83%BC%E3%83%A0%E3%81%AE%20%E5%85%A5%E9%96%80&url=https%3A%2F%2Fexample.com%2Fposts%2F1%3Fref%3Dfeed%26lang%3Dja',
    )
    expect(
      actions
        .getByRole('link', { name: 'Bluesky', hidden: true })
        .getAttribute('href'),
    ).toBe(
      'https://bsky.app/intent/compose?text=R%26D%20%E3%83%81%E3%83%BC%E3%83%A0%E3%81%AE%20%E5%85%A5%E9%96%80%20https%3A%2F%2Fexample.com%2Fposts%2F1%3Fref%3Dfeed%26lang%3Dja',
    )
    expect(
      actions
        .getByRole('link', { name: 'はてなブックマーク', hidden: true })
        .getAttribute('href'),
    ).toBe(
      'https://b.hatena.ne.jp/entry/panel/?url=https%3A%2F%2Fexample.com%2Fposts%2F1%3Fref%3Dfeed%26lang%3Dja',
    )
  })

  it('リンクをコピーすると元記事の URL がクリップボードに入り、コピーしたことを表示する', async () => {
    openArticle({
      url: 'https://example.com/posts/1?ref=feed&lang=ja',
      titleJa: 'R&D チームの 入門',
    })
    const user = userEvent.setup()
    const actions = within(
      await screen.findByRole('region', { name: '記事の操作' }),
    )

    await user.click(
      actions.getByRole('button', { name: 'リンクをコピー', hidden: true }),
    )

    expect(await navigator.clipboard.readText()).toBe(
      'https://example.com/posts/1?ref=feed&lang=ja',
    )
    expect(
      await actions.findByRole('button', {
        name: 'コピーしました',
        hidden: true,
      }),
    ).toBeTruthy()
  })

  it('クリップボードへの書き込みが拒否されると、コピーできなかったことを表示する', async () => {
    openArticle({
      url: 'https://example.com/posts/1',
      titleJa: '入門',
    })
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
      new DOMException('denied', 'NotAllowedError'),
    )
    const actions = within(
      await screen.findByRole('region', { name: '記事の操作' }),
    )

    await user.click(
      actions.getByRole('button', { name: 'リンクをコピー', hidden: true }),
    )

    expect(
      await actions.findByRole('button', {
        name: 'コピーできませんでした',
        hidden: true,
      }),
    ).toBeTruthy()
  })

  it('端末の共有機能があれば、共有ボタンで日本語のタイトルと元記事の URL を渡す', async () => {
    const shared: ShareData[] = []
    vi.stubGlobal(
      'navigator',
      Object.assign(Object.create(navigator), {
        share: async (data: ShareData) => {
          shared.push(data)
        },
      }),
    )
    openArticle({
      url: 'https://example.com/posts/1?ref=feed&lang=ja',
      titleJa: 'R&D チームの 入門',
    })
    const user = userEvent.setup()

    const actions = within(
      await screen.findByRole('region', { name: '記事の操作' }),
    )
    await user.click(actions.getByRole('button', { name: '共有' }))

    expect(shared).toEqual([
      {
        title: 'R&D チームの 入門',
        url: 'https://example.com/posts/1?ref=feed&lang=ja',
      },
    ])
  })
})
