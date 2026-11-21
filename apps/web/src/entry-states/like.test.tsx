import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

describe('いいねのキー操作', () => {
  it('l で開いている記事にいいねし、もう一度押すと取り消す', async () => {
    const entry = {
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
    const statePuts: unknown[] = []
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      const body =
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path.startsWith('/api/entries?'))
        return Response.json({ entries: [entry], next: null, as_of: 0 })
      if (path === '/api/entries/101/state') {
        statePuts.push(body)
        return Response.json({ read: true, starred: false, liked: body.liked })
      }
      if (path === '/api/entries/101/similar')
        return Response.json({ related: [], duplicates: [] })
      if (path === '/api/entries/101')
        return Response.json({
          ...entry,
          author: null,
          site_url: null,
          content_html: '<p>body</p>',
          fulltext_html: null,
          content_ja_html: null,
        })
      throw new Error(`unexpected request ${path}`)
    })
    history.replaceState(null, '', '/all/entries/101')
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>,
    )
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()

    await user.keyboard('l')
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: '記事の操作' })).getByRole(
          'button',
          { name: 'いいね', pressed: true },
        ),
      ).toBeTruthy(),
    )
    await user.keyboard('l')

    await waitFor(() =>
      expect(statePuts).toEqual([{ liked: true }, { liked: false }]),
    )
  })
})

describe('読み終えた記事の評価', () => {
  it.each([
    ['いいね', { liked: true }],
    ['保存', { starred: true }],
  ])(
    '本文の下の%sボタンで記事を評価すると本文の上のボタンにも反映する',
    async (name, patch) => {
      const entry = {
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
      const statePuts: unknown[] = []
      vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
        if (path === '/api/tree')
          return Response.json({
            folders: [],
            unfiled: [],
            unread: 0,
            starred: 0,
            liked: 0,
          })
        if (path.startsWith('/api/entries?'))
          return Response.json({ entries: [entry], next: null, as_of: 0 })
        if (path === '/api/entries/101/state') {
          statePuts.push(JSON.parse(String(init?.body)))
          return Response.json({
            read: true,
            starred: false,
            liked: false,
            ...patch,
          })
        }
        if (path === '/api/entries/101/similar')
          return Response.json({ related: [], duplicates: [] })
        if (path === '/api/entries/101')
          return Response.json({
            ...entry,
            author: null,
            site_url: null,
            content_html: '<p>body</p>',
            fulltext_html: null,
            content_ja_html: null,
          })
        throw new Error(`unexpected request ${path}`)
      })
      history.replaceState(null, '', '/all/entries/101')
      render(
        <QueryClientProvider client={new QueryClient()}>
          <App />
        </QueryClientProvider>,
      )
      const end = within(
        await screen.findByRole('region', { name: '読み終えた記事の操作' }),
      )

      await userEvent.setup().click(end.getByRole('button', { name }))

      await waitFor(() => expect(statePuts).toEqual([patch]))
      expect(
        within(screen.getByRole('region', { name: '記事の操作' })).getByRole(
          'button',
          { pressed: true },
        ),
      ).toBeTruthy()
    },
  )
})
