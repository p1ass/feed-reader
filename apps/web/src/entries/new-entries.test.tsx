import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

function summary(id: number, title: string) {
  return {
    id,
    feed_id: 10,
    feed_title: 'Example Blog',
    url: `https://blog.example.com/${id}`,
    title,
    title_ja: null,
    excerpt: null,
    thumbnail_url: null,
    sort_at: 1_767_225_600_000,
    read: false,
    starred: false,
    liked: false,
  }
}

function stubApi() {
  const requested: string[] = []
  const pages = [
    { entries: [summary(101, 'Old post')], next: null, as_of: 1000 },
    {
      entries: [summary(102, 'New post'), summary(101, 'Old post')],
      next: null,
      as_of: 2000,
    },
  ]
  vi.stubGlobal('fetch', async (path: string) => {
    requested.push(path)
    if (path === '/api/tree')
      return Response.json({
        folders: [],
        unfiled: [],
        unread: 0,
        starred: 0,
        liked: 0,
      })
    if (path === '/api/entries/new-count?view=all&since=1000')
      return Response.json({ count: 1 })
    if (path === '/api/entries/new-count?view=all&since=2000')
      return Response.json({ count: 0 })
    if (path.startsWith('/api/entries?')) return Response.json(pages.shift())
    throw new Error(`unexpected request ${path}`)
  })
  return requested
}

function renderAppAt(url: string) {
  history.replaceState(null, '', url)
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <App />
    </QueryClientProvider>,
  )
}

describe('新着の記事', () => {
  it('画面に戻ったときに新着があれば件数を表示し、押すまで一覧を変えない', async () => {
    stubApi()
    renderAppAt('/all')
    await screen.findByText('Old post')

    act(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })

    await screen.findByRole('button', { name: '新着 1 件' })
    expect(screen.queryByText('New post')).toBeNull()
  })

  it('新着の件数を押すと一覧を先頭から読み込み直し、新着の記事にフォーカスする', async () => {
    stubApi()
    renderAppAt('/all')
    await screen.findByText('Old post')
    act(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    })

    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: '新着 1 件' }))

    await screen.findByText('New post')
    expect(screen.queryByRole('button', { name: /新着/ })).toBeNull()
    await waitFor(() =>
      expect(document.activeElement?.closest('li')?.dataset.entryId).toBe(
        '102',
      ),
    )
  })

  it('一覧を読み込んだ直後には新着を問い合わせない', async () => {
    const requested = stubApi()
    renderAppAt('/all')

    await screen.findByText('Old post')

    expect(requested.join()).not.toContain('new-count')
  })
})
