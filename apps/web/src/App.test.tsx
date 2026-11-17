import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'
import { setViewportWidth } from './test/setup.ts'

function summary(id: number, title: string) {
  return {
    id,
    feed_id: 10,
    feed_title: 'Example Blog',
    url: `https://blog.example.com/${id}`,
    title,
    title_ja: null,
    sort_at: 1_767_225_600_000,
    read: false,
    starred: false,
  }
}

type Sent = { method: string; path: string; body: unknown }

function stubApi(listed: ReturnType<typeof summary>[], asOf = 0) {
  const sent: Sent[] = []
  const respond = (method: string, path: string) => {
    if (path === '/api/tree')
      return { folders: [], unfiled: [], unread: 0, starred: 0 }
    if (path.startsWith('/api/entries?'))
      return { entries: listed, next: null, as_of: asOf }
    if (method === 'PUT' && /^\/api\/entries\/\d+\/state$/.test(path))
      return { read: true, starred: false }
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

describe('keyboard shortcuts', () => {
  it('j opens the first entry and then each next one in the order the list shows', async () => {
    stubApi([
      summary(103, 'First post'),
      summary(101, 'Second post'),
      summary(102, 'Third post'),
    ])
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Third post')
    const user = userEvent.setup()

    await user.keyboard('jj')

    expect(location.pathname).toBe('/all/entries/101')
  })

  it('k opens the entry above the open one', async () => {
    stubApi([
      summary(101, 'First post'),
      summary(102, 'Second post'),
      summary(103, 'Third post'),
    ])
    history.replaceState(null, '', '/all/entries/103')
    renderApp()
    await screen.findByText('First post')
    const user = userEvent.setup()

    await user.keyboard('k')

    expect(location.pathname).toBe('/all/entries/102')
  })

  it('j on the last entry stays on it', async () => {
    stubApi([summary(101, 'First post'), summary(102, 'Second post')])
    history.replaceState(null, '', '/all/entries/102')
    renderApp()
    await screen.findByText('First post')
    const user = userEvent.setup()

    await user.keyboard('j')

    expect(location.pathname).toBe('/all/entries/102')
  })

  it('k on the first entry stays on it', async () => {
    stubApi([summary(101, 'First post'), summary(102, 'Second post')])
    history.replaceState(null, '', '/all/entries/101')
    renderApp()
    await screen.findByText('Second post')
    const user = userEvent.setup()

    await user.keyboard('k')

    expect(location.pathname).toBe('/all/entries/101')
  })

  it('Back after moving through articles with j returns to the list', async () => {
    stubApi([
      summary(101, 'First post'),
      summary(102, 'Second post'),
      summary(103, 'Third post'),
    ])
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Third post')
    const user = userEvent.setup()
    await user.keyboard('jjj')

    history.back()

    await waitFor(() => expect(location.pathname).toBe('/all'))
  })

  it('s stars the open article', async () => {
    const sent = stubApi([summary(101, 'First post')])
    history.replaceState(null, '', '/all/entries/101')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()

    await user.keyboard('s')

    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PUT',
        path: '/api/entries/101/state',
        body: { starred: true },
      }),
    )
  })

  it('m marks the article that opening just marked read as unread again', async () => {
    const sent = stubApi([summary(101, 'First post')])
    history.replaceState(null, '', '/all/entries/101')
    renderApp()
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PUT',
        path: '/api/entries/101/state',
        body: { read: true },
      }),
    )
    const user = userEvent.setup()

    await user.keyboard('m')

    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PUT',
        path: '/api/entries/101/state',
        body: { read: false },
      }),
    )
  })

  it('Shift+A marks read only what was loaded, not entries that arrived since', async () => {
    const sent = stubApi([summary(101, 'First post')], 1_767_225_600_000)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('First post')
    const user = userEvent.setup()

    await user.keyboard('{Shift>}A{/Shift}')

    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'POST',
        path: '/api/mark-read',
        body: { view: 'all', older_than: 1_767_225_600_000 },
      }),
    )
  })

  it('/ focuses the search box without typing a slash into it', async () => {
    stubApi([])
    history.replaceState(null, '', '/all')
    renderApp()
    const search = screen.getByRole('searchbox', { name: '記事を検索' })
    const user = userEvent.setup()

    await user.keyboard('/')

    expect(document.activeElement).toBe(search)
    expect(search).toHaveProperty('value', '')
  })

  it('letters typed into the search box are text, not shortcuts', async () => {
    stubApi([summary(101, 'First post')])
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('First post')
    const user = userEvent.setup()

    await user.type(screen.getByRole('searchbox', { name: '記事を検索' }), 'jk')

    expect(location.pathname).toBe('/all')
    expect(
      screen.getByRole('searchbox', { name: '記事を検索' }),
    ).toHaveProperty('value', 'jk')
  })

  it('[ hides the sidebar on a wide screen and it stays hidden after a reload', async () => {
    stubApi([])
    setViewportWidth(1280)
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
    stubApi([])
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
