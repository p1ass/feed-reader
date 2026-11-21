import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

describe('記事の一覧', () => {
  it('一覧の末尾近くの記事を開くと、次のページの記事を読み込む', async () => {
    const first = {
      id: 101,
      feed_id: 10,
      feed_title: 'Example Blog',
      url: 'https://blog.example.com/101',
      title: 'First post',
      title_ja: null,
      excerpt: null,
      thumbnail_url: null,
      sort_at: 1_767_225_600_000,
      read: true,
      starred: false,
      liked: false,
    }
    const second = {
      ...first,
      id: 102,
      url: 'https://blog.example.com/102',
      title: 'Second post',
    }
    vi.stubGlobal('fetch', async (path: string) => {
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/entries/101')
        return Response.json({
          ...first,
          author: null,
          site_url: null,
          content_html: '<p>body</p>',
          fulltext_html: null,
          content_ja_html: null,
        })
      if (path === '/api/entries/101/similar')
        return Response.json({ related: [], duplicates: [] })
      if (path.includes('cursor='))
        return Response.json({ entries: [second], next: null, as_of: 0 })
      return Response.json({
        entries: [first],
        next: 'n1767225600000.101',
        as_of: 0,
      })
    })
    history.replaceState(null, '', '/all/entries/101')

    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Second post')).toBeDefined()
  })
})
