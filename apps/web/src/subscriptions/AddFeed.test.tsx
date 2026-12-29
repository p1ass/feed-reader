import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

describe('フィードのないページの購読', () => {
  it('検出した記事を確認して購読すると、ページとして登録して購読したフィードを開く', async () => {
    const subscribed: unknown[] = []
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/subscriptions/discover')
        return Response.json({
          kind: 'page',
          page: {
            url: 'https://research.example/usa/',
            title: '米国の調査',
            subscribed: null,
          },
          source: 'rendered-page',
          entries: [
            { title: '2027年の米国経済見通し', published_at: 1798070400000 },
            { title: '金融政策モニターの解説', published_at: null },
            { title: '州会社法の改正案の解説', published_at: null },
          ],
        })
      if (path === '/api/feeds') {
        subscribed.push(JSON.parse(String(init?.body)))
        return Response.json(
          { kind: 'subscribed', feed_id: 9 },
          { status: 201 },
        )
      }
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    history.replaceState(null, '', '/')
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>,
    )
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: /フィードを追加/ }),
    )
    await user.type(
      screen.getByRole('textbox', { name: 'サイトかフィードの URL' }),
      'https://research.example/usa/',
    )
    await user.click(screen.getByRole('button', { name: '検索' }))
    const found = await screen.findByRole('list', { name: '検出した記事' })
    expect(within(found).getByText('2027年の米国経済見通し')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '購読する' }))

    await vi.waitFor(() => expect(location.pathname).toBe('/feed/9'))
    expect(subscribed).toEqual([
      {
        url: 'https://research.example/usa/',
        source: 'rendered-page',
        folder: { kind: 'none' },
      },
    ])
  })
})
