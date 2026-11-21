import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

beforeEach(() => {
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/tree')
      return Response.json({
        folders: [],
        unfiled: [],
        unread: 0,
        starred: 0,
        liked: 0,
      })
    if (path.startsWith('/api/search?')) return Response.json({ hits: [] })
    return Response.json({ entries: [], next: null, as_of: 0 })
  })
})

describe('検索欄', () => {
  it('ブラウザの履歴移動で検索語が変わると、入力欄の文字も変わる', async () => {
    history.replaceState(null, '', '/all?q=second')
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>,
    )

    history.replaceState(null, '', '/all?q=first')
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    await waitFor(() =>
      expect(
        screen.getByRole('searchbox', { name: '記事を検索' }),
      ).toHaveProperty('value', 'first'),
    )
  })

  it('末尾に空白を入力しても、検索の確定後に空白が消えない', async () => {
    history.replaceState(null, '', '/all')
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>,
    )

    await userEvent
      .setup()
      .type(screen.getByRole('searchbox', { name: '記事を検索' }), 'rust ')

    await waitFor(() => expect(location.search).toBe('?q=rust'))
    expect(
      screen.getByRole('searchbox', { name: '記事を検索' }),
    ).toHaveProperty('value', 'rust ')
  })
})
