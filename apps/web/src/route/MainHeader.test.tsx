import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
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

type Sent = { method: string; path: string; body: unknown }

function stubApi(listed: ReturnType<typeof summary>[], asOf = 0) {
  const sent: Sent[] = []
  const respond = (method: string, path: string) => {
    if (path === '/api/tree')
      return { folders: [], unfiled: [], unread: 0, starred: 0, liked: 0 }
    if (path.startsWith('/api/entries?'))
      return { entries: listed, next: null, as_of: asOf }
    if (method === 'PUT' && /^\/api\/entries\/\d+\/state$/.test(path))
      return { read: true, starred: false, liked: false }
    if (/^\/api\/entries\/\d+\/similar$/.test(path))
      return { related: [], duplicates: [] }
    const detail = /^\/api\/entries\/(\d+)$/.exec(path)
    const entry = listed.find(e => e.id === Number(detail?.[1]))
    if (entry)
      return {
        ...entry,
        author: null,
        site_url: null,
        content_html: '<p>body</p>',
        fulltext_html: null,
        content_ja_html: null,
      }
    if (path === '/api/mark-read') return { marked: listed.length }
    if (path.startsWith('/api/search?')) return { hits: [] }
    throw new Error(`unexpected request ${method} ${path}`)
  }
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    sent.push({ method, path: input, body })
    return Response.json(respond(method, input))
  })
  return sent
}

function renderApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

describe('未読のみの切り替え', () => {
  it('記憶した未読のみで開いた未読の指定がない URL でも、未読のみを解除できる', async () => {
    stubApi([summary(101, 'First post')])
    history.replaceState(null, '', '/all')
    const first = renderApp()
    const user = userEvent.setup()
    await user.click(
      screen.getByRole('switch', { name: '未読のみ', hidden: true }),
    )
    first.unmount()
    history.replaceState(null, '', '/all')
    renderApp()

    await user.click(
      screen.getByRole('switch', { name: '未読のみ', hidden: true }),
    )

    expect(
      screen.getByRole('switch', { name: '未読のみ', hidden: true }),
    ).toHaveProperty('checked', false)
  })
})
