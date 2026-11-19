import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'

describe('記事のシート', () => {
  it('記事の描画に失敗しても、エラーを表示して一覧へ戻るボタンを残す', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const entry = {
      id: 101,
      feed_id: 10,
      feed_title: 'Example Blog',
      url: 'https://blog.example.com/101',
      title: 'Broken post',
      title_ja: null,
      excerpt: null,
      thumbnail_url: null,
      sort_at: 1_767_225_600_000,
      read: true,
      starred: false,
      liked: false,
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
          ...entry,
          sort_at: 8_640_000_000_000_001,
          author: null,
          site_url: null,
          content_html: '<p>body</p>',
          fulltext_html: null,
          content_ja_html: null,
        })
      return Response.json({ entries: [entry], next: null, as_of: 0 })
    })
    history.replaceState(null, '', '/all/entries/101')

    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>,
    )

    expect((await screen.findByRole('alert')).textContent).toBe(
      '記事を表示できませんでした',
    )
    expect(screen.getByRole('button', { name: '一覧' })).toBeDefined()
  })
})
