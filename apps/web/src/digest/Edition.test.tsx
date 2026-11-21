import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

function summary(id: number, title: string, state = {}) {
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
    ...state,
  }
}

type Sent = { method: string; path: string; body: unknown }

function stubApi(listed: ReturnType<typeof summary>[]) {
  const sent: Sent[] = []
  const respond = (method: string, path: string, body: never) => {
    if (path === '/api/tree')
      return { folders: [], unfiled: [], unread: 0, starred: 0, liked: 0 }
    if (path.startsWith('/api/entries?'))
      return { entries: listed, next: null, as_of: 0 }
    if (path === '/api/entries/read') return { marked: 1 }
    if (path === '/api/front-page') {
      const { ids, size } = body as { ids: number[]; size: number }
      return {
        stories: ids.slice(0, size).map(id => ({
          ...listed.find(e => e.id === id),
          score: 0.5,
          basis: 'recency',
        })),
        basis: 'recency',
        signals: 0,
      }
    }
    if (method === 'PUT')
      return { read: true, starred: false, liked: false, ...(body as object) }
    if (path.endsWith('/similar')) return { related: [], duplicates: [] }
    const entry = listed.find(e => path === `/api/entries/${e.id}`)
    if (entry)
      return {
        ...entry,
        author: null,
        site_url: null,
        content_html: '<p>body</p>',
        fulltext_html: null,
        content_ja_html: null,
      }
    throw new Error(`unexpected request ${method} ${path}`)
  }
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    sent.push({ method, path, body })
    return Response.json(respond(method, path, body as never))
  })
  return sent
}

function renderApp() {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <App />
    </QueryClientProvider>,
  )
}

const statePuts = (sent: Sent[], id: number) =>
  sent
    .filter(s => s.method === 'PUT' && s.path === `/api/entries/${id}/state`)
    .map(s => s.body)

describe('ダイジェストのデッキ', () => {
  it('→ で記事を既読にして次の記事を表示する', async () => {
    const sent = stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()

    await user.keyboard('{ArrowRight}')

    await screen.findByRole('heading', { name: 'Second post' })
    await waitFor(() => expect(statePuts(sent, 1)).toEqual([{ read: true }]))
  })

  it('↑ で記事を保存して既読にする', async () => {
    const sent = stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()

    await user.keyboard('{ArrowUp}')

    await waitFor(() =>
      expect(statePuts(sent, 1)).toEqual([{ starred: true, read: true }]),
    )
  })

  it('l で記事にいいねして既読にする', async () => {
    const sent = stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()

    await user.keyboard('l')

    await waitFor(() =>
      expect(statePuts(sent, 1)).toEqual([{ liked: true, read: true }]),
    )
  })

  it('描画を待たずに連続して → を押しても記事を 1 件ずつ判断する', async () => {
    const sent = stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })

    act(() => {
      fireEvent.keyDown(window, { key: 'ArrowRight' })
      fireEvent.keyDown(window, { key: 'ArrowRight' })
    })

    await waitFor(() => expect(statePuts(sent, 2)).toEqual([{ read: true }]))
    expect(statePuts(sent, 1)).toEqual([{ read: true }])
  })

  it('件数をクリックで切り替えたあともキー操作で判断できる', async () => {
    const sent = stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: '15' }))
    await screen.findByRole('radio', { name: '15', checked: true })

    await user.keyboard('{ArrowRight}')

    await waitFor(() => expect(statePuts(sent, 1)).toEqual([{ read: true }]))
  })

  it('z で取り消すと判断で変更した項目を元に戻し、同じ記事を再度表示する', async () => {
    const sent = stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()
    await user.keyboard('s')
    await screen.findByRole('heading', { name: 'Second post' })

    await user.keyboard('z')

    await screen.findByRole('heading', { name: 'First post' })
    await waitFor(() =>
      expect(statePuts(sent, 1)).toEqual([
        { starred: true, read: true },
        { read: false, starred: false },
      ]),
    )
  })

  it('判断の前から保存済みの記事を取り消しても保存は解除しない', async () => {
    const sent = stubApi([
      summary(1, 'First post', { starred: true }),
      summary(2, 'Second post'),
    ])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()
    await user.keyboard('s')
    await screen.findByRole('heading', { name: 'Second post' })

    await user.keyboard('{ArrowLeft}')

    await waitFor(() =>
      expect(statePuts(sent, 1)).toEqual([
        { starred: true, read: true },
        { read: false },
      ]),
    )
  })

  it('シートを開いている間の s は記事の保存だけを切り替え、次の記事へ進まない', async () => {
    const sent = stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()
    await user.keyboard('{Enter}')
    within(await screen.findByRole('region', { name: '記事の操作' })).getByRole(
      'button',
      { name: /保存/, pressed: false },
    )
    await waitFor(() => expect(statePuts(sent, 1)).toEqual([{ read: true }]))

    await user.keyboard('s')
    await waitFor(() =>
      expect(statePuts(sent, 1)).toEqual([{ read: true }, { starred: true }]),
    )
    await user.keyboard('{Escape}')

    await screen.findByRole('heading', { name: 'First post' })
    expect(screen.queryByRole('heading', { name: 'Second post' })).toBeNull()
  })

  it('すべて判断すると終了画面に判断ごとの件数と保存した記事のタイトルを表示する', async () => {
    stubApi([summary(1, 'Saved post'), summary(2, 'Skipped post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'Saved post' })
    const user = userEvent.setup()

    await user.keyboard('s')
    await screen.findByRole('heading', { name: 'Skipped post' })
    await user.keyboard('{ArrowRight}')

    await screen.findByRole('heading', { name: 'すべて確認しました' })
    expect(screen.getByText('保存').nextSibling?.textContent).toBe('1')
    expect(screen.getByText('スキップ').nextSibling?.textContent).toBe('1')
    expect(
      screen.getByRole('list', { name: '保存といいねをした記事' }).textContent,
    ).toContain('Saved post')
  })

  it('再読み込みしても判断済みの記事に戻らず続きから表示する', async () => {
    stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    const first = renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    await userEvent.setup().keyboard('{ArrowRight}')
    await screen.findByRole('heading', { name: 'Second post' })
    first.unmount()

    renderApp()

    await screen.findByRole('heading', { name: 'Second post' })
    expect(screen.queryByRole('heading', { name: 'First post' })).toBeNull()
  })
})

describe('ダイジェストの一面', () => {
  it('Space で表示中のページを既読にして、残りの記事で次のページを表示する', async () => {
    localStorage.setItem('feed-reader:edition-layout', 'front')
    const sent = stubApi([
      summary(1, 'Post 1'),
      summary(2, 'Post 2'),
      summary(3, 'Post 3'),
      summary(4, 'Post 4'),
      summary(5, 'Post 5'),
      summary(6, 'Post 6'),
      summary(7, 'Post 7'),
      summary(8, 'Post 8'),
      summary(9, 'Post 9'),
      summary(10, 'Post 10'),
      summary(11, 'Post 11'),
      summary(12, 'Post 12'),
      summary(13, 'Post 13'),
    ])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'Post 1' })
    const user = userEvent.setup()

    await user.keyboard(' ')

    await screen.findByRole('heading', { name: 'Post 13' })
    expect(screen.queryByRole('heading', { name: 'Post 1' })).toBeNull()
    expect(sent.filter(s => s.path === '/api/front-page').at(-1)?.body).toEqual(
      {
        ids: [13],
        size: 12,
        headlines: 4,
      },
    )
    await waitFor(
      () =>
        expect(sent.find(s => s.path === '/api/entries/read')?.body).toEqual({
          ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        }),
      { timeout: 2000 },
    )
  })

  it('Shift+Space で前のページに戻る', async () => {
    localStorage.setItem('feed-reader:edition-layout', 'front')
    stubApi([
      summary(1, 'Post 1'),
      summary(2, 'Post 2'),
      summary(3, 'Post 3'),
      summary(4, 'Post 4'),
      summary(5, 'Post 5'),
      summary(6, 'Post 6'),
      summary(7, 'Post 7'),
      summary(8, 'Post 8'),
      summary(9, 'Post 9'),
      summary(10, 'Post 10'),
      summary(11, 'Post 11'),
      summary(12, 'Post 12'),
      summary(13, 'Post 13'),
    ])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'Post 1' })
    const user = userEvent.setup()
    await user.keyboard(' ')
    await screen.findByRole('heading', { name: 'Post 13' })

    await user.keyboard('{Shift>} {/Shift}')

    await screen.findByRole('heading', { name: 'Post 1' })
  })

  it('最後のページを読み進めると終了画面を表示する', async () => {
    localStorage.setItem('feed-reader:edition-layout', 'front')
    stubApi([summary(1, 'Only post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'Only post' })

    await userEvent.setup().keyboard(' ')

    await screen.findByRole('heading', { name: 'すべて確認しました' })
  })

  it('デッキで判断した記事は一面に切り替えても掲載しない', async () => {
    const sent = stubApi([summary(1, 'First post'), summary(2, 'Second post')])
    history.replaceState(null, '', '/all?mode=edition')
    renderApp()
    await screen.findByRole('heading', { name: 'First post' })
    const user = userEvent.setup()
    await user.keyboard('{ArrowRight}')
    await screen.findByRole('heading', { name: 'Second post' })

    await user.click(screen.getByRole('radio', { name: '一面' }))

    await waitFor(() =>
      expect(sent.find(s => s.path === '/api/front-page')?.body).toEqual({
        ids: [2],
        size: 12,
        headlines: 4,
      }),
    )
  })
})
