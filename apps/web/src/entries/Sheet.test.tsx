import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

describe('記事のシート', () => {
  it('行を押し始めた時点で本文を取得しておき、離した瞬間に読み込み中を挟まず記事を表示する', async () => {
    const sent = stubApi([summary(101, 'First post')])
    history.replaceState(null, '', '/all')
    renderApp()
    const row = await screen.findByRole('link', { name: /First post/ })

    fireEvent.pointerDown(row)
    await waitFor(() =>
      expect(sent.map(r => r.path)).toContain('/api/entries/101'),
    )
    await act(async () => {})
    fireEvent.click(row)

    expect(screen.queryByRole('heading', { name: 'First post' })).not.toBe(null)
  })

  it('Esc で閉じると URL が一覧に戻り、開いていた記事の行にフォーカスが戻る', async () => {
    stubApi([summary(101, 'First post'), summary(102, 'Second post')])
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Second post')
    const user = userEvent.setup()
    await user.keyboard('jjo')
    await screen.findByRole('heading', { name: 'Second post' })

    await user.keyboard('{Escape}')

    await waitFor(() => expect(location.pathname).toBe('/all'))
    await waitFor(() =>
      expect(document.activeElement?.closest('li')?.dataset.entryId).toBe(
        '102',
      ),
    )
  })

  it('シートの中で j で移動してから閉じると、最後に表示した記事の行にフォーカスが戻る', async () => {
    stubApi([summary(101, 'First post'), summary(102, 'Second post')])
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Second post')
    const user = userEvent.setup()
    await user.keyboard('jo')
    await screen.findByRole('heading', { name: 'First post' })
    await user.keyboard('j')
    await screen.findByRole('heading', { name: 'Second post' })

    await user.keyboard('{Escape}')

    await waitFor(() =>
      expect(document.activeElement?.closest('li')?.dataset.entryId).toBe(
        '102',
      ),
    )
  })

  it('閉じたあとにブラウザで戻っても、閉じたシートを再度開かない', async () => {
    stubApi([summary(101, 'First post')])
    history.replaceState(null, '', '/starred')
    history.pushState(null, '', '/all')
    renderApp()
    await screen.findByText('First post')
    const user = userEvent.setup()
    await user.keyboard('jo')
    await screen.findByRole('heading', { name: 'First post' })
    await user.keyboard('{Escape}')
    await waitFor(() => expect(location.pathname).toBe('/all'))

    history.back()

    await waitFor(() => expect(location.pathname).toBe('/starred'))
  })
})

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
