import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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

describe('キーボードショートカット', () => {
  it('j はフォーカスを移すだけで記事を開かず、o でフォーカス中の記事を開く', async () => {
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
    expect(location.pathname).toBe('/all')

    await user.keyboard('o')
    expect(location.pathname).toBe('/all/entries/101')
  })

  it('k は開いている記事の一つ上の記事を開く', async () => {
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

  it('最後の記事で j を押しても最後の記事のまま動かない', async () => {
    stubApi([summary(101, 'First post'), summary(102, 'Second post')])
    history.replaceState(null, '', '/all/entries/102')
    renderApp()
    await screen.findByText('First post')
    const user = userEvent.setup()

    await user.keyboard('j')

    expect(location.pathname).toBe('/all/entries/102')
  })

  it('最初の記事で k を押しても最初の記事のまま動かない', async () => {
    stubApi([summary(101, 'First post'), summary(102, 'Second post')])
    history.replaceState(null, '', '/all/entries/101')
    renderApp()
    await screen.findByText('Second post')
    const user = userEvent.setup()

    await user.keyboard('k')

    expect(location.pathname).toBe('/all/entries/101')
  })

  it('シートの中で j で記事を移動したあとにブラウザで戻ると一覧に戻る', async () => {
    stubApi([
      summary(101, 'First post'),
      summary(102, 'Second post'),
      summary(103, 'Third post'),
    ])
    history.replaceState(null, '', '/all')
    renderApp()
    await screen.findByText('Third post')
    const user = userEvent.setup()
    await user.keyboard('jo')
    await user.keyboard('jj')
    expect(location.pathname).toBe('/all/entries/103')

    history.back()

    await waitFor(() => expect(location.pathname).toBe('/all'))
  })

  it('s は開いている記事を保存する', async () => {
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

  it('m は開いたときに既読になった記事を未読に戻す', async () => {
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

  it('Shift+A は一覧を読み込んだ時点までの記事だけを既読にし、そのあとに届いた記事は既読にしない', async () => {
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

  it('/ は検索欄にフォーカスし、スラッシュは入力しない', async () => {
    stubApi([])
    history.replaceState(null, '', '/all')
    renderApp()
    const search = screen.getByRole('searchbox', { name: '記事を検索' })
    const user = userEvent.setup()

    await user.keyboard('/')

    expect(document.activeElement).toBe(search)
    expect(search).toHaveProperty('value', '')
  })

  it('検索欄に入力した文字はショートカットとして扱わない', async () => {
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

  it('広い画面で [ を押すとサイドバーが閉じ、再読み込みしても閉じたまま', async () => {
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

  it('狭い画面で [ を押しても、ウィンドウを広げたときにサイドバーは閉じていない', async () => {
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
