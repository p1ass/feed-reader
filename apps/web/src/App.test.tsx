import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'
import { setViewportWidth } from './test/setup.ts'

const AS_OF = 1_767_225_600_000

function summary(id: number, title: string) {
  return {
    id,
    feed_id: 10,
    feed_title: 'Example Blog',
    url: `https://blog.example.com/${id}`,
    title,
    title_ja: null,
    sort_at: AS_OF - id * 60_000,
    read: false,
    starred: false,
  }
}

const listed = [
  summary(101, 'First post'),
  summary(102, 'Second post'),
  summary(103, 'Third post'),
]

type Sent = { method: string; path: string; body: unknown }
let sent: Sent[]

function respond(method: string, path: string) {
  if (path === '/api/tree')
    return {
      folders: [{ id: 1, name: 'Tech', unread: 3, feeds: [] }],
      unfiled: [],
      unread: 3,
      starred: 0,
    }
  if (path.startsWith('/api/entries?'))
    return { entries: listed, next: null, as_of: AS_OF }
  const state = /^\/api\/entries\/(\d+)\/state$/.exec(path)
  if (method === 'PUT' && state) return { read: true, starred: false }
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
  if (path === '/api/mark-read') return { marked: 3 }
  if (path.startsWith('/api/search?')) return { hits: [] }
  throw new Error(`unexpected request ${method} ${path}`)
}

beforeEach(() => {
  sent = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    sent.push({ method, path: input, body })
    return Response.json(respond(method, input))
  })
})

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

describe('keyboard shortcuts', () => {
  it('j and k walk the list in the order shown and stop at either end', async () => {
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Third post')
    const user = userEvent.setup()

    await user.keyboard('j')
    expect(location.pathname).toBe('/all/entries/101')
    await user.keyboard('jjj')
    expect(location.pathname).toBe('/all/entries/103')
    await user.keyboard('kkkk')
    expect(location.pathname).toBe('/all/entries/101')
  })

  it('moving with j adds one history step so Back returns to the list', async () => {
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Third post')
    const user = userEvent.setup()
    const before = history.length

    await user.keyboard('jjj')

    expect(history.length).toBe(before + 1)
  })

  it('s stars the open article', async () => {
    history.replaceState(null, '', '/all/entries/102')
    renderApp()
    await screen.findByText('Third post')
    await screen.findByRole('heading', { name: 'Second post' })
    const user = userEvent.setup()

    await user.keyboard('s')

    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PUT',
        path: '/api/entries/102/state',
        body: { starred: true },
      }),
    )
  })

  it('m marks the article that opening just marked read as unread again', async () => {
    history.replaceState(null, '', '/all/entries/102')
    renderApp()
    await screen.findByText('Third post')
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PUT',
        path: '/api/entries/102/state',
        body: { read: true },
      }),
    )
    const user = userEvent.setup()

    await user.keyboard('m')

    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PUT',
        path: '/api/entries/102/state',
        body: { read: false },
      }),
    )
  })

  it('Shift+A marks read only what was loaded, not entries that arrived since', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Third post')
    const user = userEvent.setup()

    await user.keyboard('{Shift>}A{/Shift}')

    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'POST',
        path: '/api/mark-read',
        body: { view: 'all', older_than: AS_OF },
      }),
    )
  })

  it('/ focuses the search box without typing a slash into it', async () => {
    history.replaceState(null, '', '/all')
    renderApp()
    const search = screen.getByRole('searchbox', { name: '記事を検索' })
    const user = userEvent.setup()

    await user.keyboard('/')

    expect(document.activeElement).toBe(search)
    expect(search).toHaveProperty('value', '')
  })

  it('letters typed into the search box are text, not shortcuts', async () => {
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Third post')
    const user = userEvent.setup()

    await user.type(screen.getByRole('searchbox', { name: '記事を検索' }), 'jk')

    expect(location.pathname).toBe('/all')
    expect(
      screen.getByRole('searchbox', { name: '記事を検索' }),
    ).toHaveProperty('value', 'jk')
  })

  it('[ hides the sidebar on a wide screen and it stays hidden after a reload', async () => {
    history.replaceState(null, '', '/all')
    const first = renderApp()
    const user = userEvent.setup()

    await user.keyboard('[[')
    first.unmount()
    renderApp()

    expect(
      screen.getByRole('button', { name: 'サイドバーを開く' }),
    ).toBeDefined()
  })

  it('[ on a narrow screen does not leave the sidebar hidden once the window is widened', async () => {
    setViewportWidth(500)
    history.replaceState(null, '', '/all')
    renderApp()
    const user = userEvent.setup()

    await user.keyboard('[[')
    act(() => setViewportWidth(1280))

    expect(
      screen.queryByRole('button', { name: 'サイドバーを開く' }),
    ).toBeNull()
  })
})
