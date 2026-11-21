import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

function serve(
  respond: (method: string, path: string) => Response | undefined,
) {
  const sent: Sent[] = []
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const body =
      typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    sent.push({ method, path, body })
    if (path === '/api/tree')
      return Response.json({
        folders: [],
        unfiled: [],
        unread: 0,
        starred: 0,
        liked: 0,
      })
    const response = respond(method, path)
    if (!response) throw new Error(`unexpected request ${method} ${path}`)
    return response
  })
  return sent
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

afterEach(() => {
  vi.useRealTimers()
})

describe('操作の失敗の知らせ', () => {
  it('保存に失敗すると知らせを表示し、再試行で同じ変更を送り直して保存する', async () => {
    const puts = [
      new Response(null, { status: 500 }),
      Response.json({ read: false, starred: true, liked: false }),
    ]
    const sent = serve((method, path) => {
      if (path.startsWith('/api/entries?'))
        return Response.json({
          entries: [summary(101, 'First post')],
          next: null,
          as_of: 0,
        })
      if (method === 'PUT') return puts.shift()
    })
    renderAppAt('/all')
    await screen.findByText('First post')
    const user = userEvent.setup()
    await user.keyboard('js')
    const status = screen.getByRole('status')
    await within(status).findByText('保存できませんでした')

    await user.click(within(status).getByRole('button', { name: '再試行' }))

    await screen.findByRole('img', { name: '保存済み' })
    expect(sent.filter(s => s.method === 'PUT')).toEqual([
      {
        method: 'PUT',
        path: '/api/entries/101/state',
        body: { starred: true },
      },
      {
        method: 'PUT',
        path: '/api/entries/101/state',
        body: { starred: true },
      },
    ])
  })

  it('いいねに失敗すると、いいねできなかったことを知らせる', async () => {
    serve((method, path) => {
      if (path.startsWith('/api/entries?'))
        return Response.json({
          entries: [summary(101, 'First post')],
          next: null,
          as_of: 0,
        })
      if (method === 'PUT') return new Response(null, { status: 500 })
    })
    renderAppAt('/all')
    await screen.findByText('First post')

    await userEvent.setup().keyboard('jl')

    await within(screen.getByRole('status')).findByText(
      'いいねできませんでした',
    )
  })

  it('一面で既読にした記事の送信に失敗すると知らせを表示し、再試行で同じ記事を送り直す', async () => {
    localStorage.setItem('feed-reader:digest-layout', 'front')
    const reads = [
      new Response(null, { status: 500 }),
      Response.json({ marked: 1 }),
    ]
    const sent = serve((method, path) => {
      if (path.startsWith('/api/entries?'))
        return Response.json({
          entries: [summary(1, 'Post 1'), summary(2, 'Post 2')],
          next: null,
          as_of: 0,
        })
      if (path === '/api/front-page')
        return Response.json({
          stories: [{ ...summary(1, 'Post 1'), score: 0.5, basis: 'recency' }],
          basis: 'recency',
          signals: 0,
        })
      if (method === 'POST' && path === '/api/entries/read')
        return reads.shift()
    })
    renderAppAt('/all?mode=digest')
    await screen.findByRole('heading', { name: 'Post 1' })
    const user = userEvent.setup()
    await user.keyboard(' ')
    const status = screen.getByRole('status')
    await within(status).findByText(
      '既読にできませんでした',
      {},
      { timeout: 2000 },
    )

    await user.click(within(status).getByRole('button', { name: '再試行' }))

    await waitFor(() =>
      expect(sent.filter(s => s.path === '/api/entries/read')).toEqual([
        { method: 'POST', path: '/api/entries/read', body: { ids: [1] } },
        { method: 'POST', path: '/api/entries/read', body: { ids: [1] } },
      ]),
    )
  })

  it('すべて既読に失敗すると知らせを表示し、再試行で同じ範囲を既読にする', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const marks = [
      new Response(null, { status: 500 }),
      Response.json({ marked: 1 }),
    ]
    const sent = serve((_, path) => {
      if (path.startsWith('/api/entries?'))
        return Response.json({
          entries: [summary(101, 'First post')],
          next: null,
          as_of: 1_767_225_600_000,
        })
      if (path === '/api/mark-read') return marks.shift()
    })
    renderAppAt('/all')
    await screen.findByText('First post')
    const user = userEvent.setup()
    await user.keyboard('{Shift>}A{/Shift}')
    const status = screen.getByRole('status')
    await within(status).findByText('すべて既読にできませんでした')

    await user.click(within(status).getByRole('button', { name: '再試行' }))

    await waitFor(() =>
      expect(sent.filter(s => s.path === '/api/mark-read')).toEqual([
        {
          method: 'POST',
          path: '/api/mark-read',
          body: { view: 'all', older_than: 1_767_225_600_000 },
        },
        {
          method: 'POST',
          path: '/api/mark-read',
          body: { view: 'all', older_than: 1_767_225_600_000 },
        },
      ]),
    )
  })

  it('閉じるを押すと知らせを消す', async () => {
    serve((method, path) => {
      if (path.startsWith('/api/entries?'))
        return Response.json({
          entries: [summary(101, 'First post')],
          next: null,
          as_of: 0,
        })
      if (method === 'PUT') return new Response(null, { status: 500 })
    })
    renderAppAt('/all')
    await screen.findByText('First post')
    const user = userEvent.setup()
    await user.keyboard('js')
    const status = screen.getByRole('status')
    await within(status).findByText('保存できませんでした')

    await user.click(within(status).getByRole('button', { name: '閉じる' }))

    expect(status.textContent).toBe('')
  })

  it('知らせは数秒で消えるが、フォーカスがある間は消えない', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    serve((method, path) => {
      if (path.startsWith('/api/entries?'))
        return Response.json({
          entries: [summary(101, 'First post')],
          next: null,
          as_of: 0,
        })
      if (method === 'PUT') return new Response(null, { status: 500 })
    })
    renderAppAt('/all')
    await screen.findByText('First post')
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await user.keyboard('js')
    const status = screen.getByRole('status')
    await within(status).findByText('保存できませんでした')
    const close = within(status).getByRole('button', { name: '閉じる' })

    act(() => close.focus())
    act(() => vi.advanceTimersByTime(20_000))
    expect(status.textContent).toContain('保存できませんでした')

    act(() => close.blur())
    act(() => vi.advanceTimersByTime(7_000))
    expect(status.textContent).toBe('')
  })

  it('ダイジェストの件数を変えて準備し直すのに失敗すると知らせを表示し、再試行で準備し直す', async () => {
    const starts = [
      Response.json({ entries: [summary(1, 'Post 1')], next: null, as_of: 0 }),
      new Response(null, { status: 500 }),
      Response.json({ entries: [summary(2, 'Post 2')], next: null, as_of: 0 }),
    ]
    serve((_, path) => {
      if (path.startsWith('/api/entries?')) return starts.shift()
    })
    renderAppAt('/all?mode=digest')
    await screen.findByRole('heading', { name: 'Post 1' })
    const user = userEvent.setup()
    await user.click(screen.getByRole('radio', { name: '15' }))
    const status = screen.getByRole('status')
    await within(status).findByText('ダイジェストを準備できませんでした')

    await user.click(within(status).getByRole('button', { name: '再試行' }))

    await screen.findByRole('heading', { name: 'Post 2' })
  })
})

describe('読み込みの失敗からの再試行', () => {
  it('一覧を読み込めなかったときは再試行で一覧を表示する', async () => {
    const lists = [
      new Response(null, { status: 500 }),
      Response.json({
        entries: [summary(101, 'First post')],
        next: null,
        as_of: 0,
      }),
    ]
    serve((_, path) => {
      if (path.startsWith('/api/entries?')) return lists.shift()
    })
    renderAppAt('/all')

    await userEvent.setup().click(
      await within(screen.getByRole('region', { name: 'すべて' })).findByRole(
        'button',
        {
          name: '再試行',
        },
      ),
    )

    await screen.findByText('First post')
  })

  it('記事を読み込めなかったときは再試行で記事を表示する', async () => {
    const details = [
      new Response(null, { status: 500 }),
      Response.json({
        ...summary(101, 'First post'),
        read: true,
        author: null,
        site_url: null,
        content_html: '<p>body</p>',
        fulltext_html: null,
        content_ja_html: null,
      }),
    ]
    serve((_, path) => {
      if (path.startsWith('/api/entries?'))
        return Response.json({ entries: [], next: null, as_of: 0 })
      if (path === '/api/entries/101') return details.shift()
      if (path === '/api/entries/101/similar')
        return Response.json({ related: [], duplicates: [] })
    })
    renderAppAt('/all/entries/101')

    await userEvent.setup().click(
      await within(screen.getByRole('region', { name: 'すべて' })).findByRole(
        'button',
        {
          name: '再試行',
        },
      ),
    )

    await screen.findByRole('heading', { name: 'First post' })
  })

  it('ダイジェストを準備できなかったときは再試行でダイジェストを始める', async () => {
    const starts = [
      new Response(null, { status: 500 }),
      Response.json({
        entries: [summary(1, 'Post 1')],
        next: null,
        as_of: 0,
      }),
    ]
    serve((_, path) => {
      if (path.startsWith('/api/entries?')) return starts.shift()
    })
    renderAppAt('/all?mode=digest')

    await userEvent.setup().click(
      await within(screen.getByRole('region', { name: 'すべて' })).findByRole(
        'button',
        {
          name: '再試行',
        },
      ),
    )

    await screen.findByRole('heading', { name: 'Post 1' })
  })

  it('一面を読み込めなかったときは再試行で一面を表示する', async () => {
    localStorage.setItem('feed-reader:digest-layout', 'front')
    const arrangements = [
      new Response(null, { status: 500 }),
      Response.json({
        stories: [{ ...summary(1, 'Post 1'), score: 0.5, basis: 'recency' }],
        basis: 'recency',
        signals: 0,
      }),
    ]
    serve((_, path) => {
      if (path.startsWith('/api/entries?'))
        return Response.json({
          entries: [summary(1, 'Post 1')],
          next: null,
          as_of: 0,
        })
      if (path === '/api/front-page') return arrangements.shift()
    })
    renderAppAt('/all?mode=digest')

    await userEvent.setup().click(
      await within(screen.getByRole('region', { name: 'すべて' })).findByRole(
        'button',
        {
          name: '再試行',
        },
      ),
    )

    await screen.findByRole('heading', { name: 'Post 1' })
  })
})
