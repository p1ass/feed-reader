import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-21T12:00:00+09:00'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('不調の確認', () => {
  it('不調なフィードを開くと、取得できない理由と取得できていない期間を表示する', async () => {
    vi.stubGlobal('fetch', async (path: string) => {
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [
            {
              id: 3,
              folder_id: null,
              title: 'Blog',
              site_url: null,
              unread: 0,
              health: {
                kind: 'failing',
                status: 'http-error',
                errorCount: 5,
                lastError: 'HTTP 410',
                lastSuccessAt: 1_794_970_800_000,
              },
            },
          ],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/status')
        return Response.json({
          lastCronAt: 1_795_229_940_000,
          lastCronError: null,
          enrich: { pending: 0, failed: 0 },
        })
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    renderApp()
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', { name: '不調なフィード 1 件' }),
    )

    const panel = screen.getByRole('dialog', { name: '確認が必要な項目' })
    expect(
      within(panel).getByText('フィードを取得できません (HTTP 410)'),
    ).toBeTruthy()
    expect(within(panel).getByText('3 日前から取得できていません')).toBeTruthy()
  })

  it('再取得して取得できると、一覧の再読み込みを待たずに取得できたことを表示し、サイドバーの不調の表示を消す', async () => {
    let refetched = false
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/feeds/3/refetch' && init?.method === 'POST') {
        refetched = true
        return Response.json({ kind: 'ok' })
      }
      if (path === '/api/tree' && refetched) return new Promise(() => {})
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [
            {
              id: 3,
              folder_id: null,
              title: 'Blog',
              site_url: null,
              unread: 0,
              health: {
                kind: 'failing',
                status: 'network-error',
                errorCount: 3,
                lastError: 'timeout',
                lastSuccessAt: null,
              },
            },
          ],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/status')
        return Response.json({
          lastCronAt: 1_795_229_940_000,
          lastCronError: null,
          enrich: { pending: 0, failed: 0 },
        })
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    renderApp()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: '不調なフィード 1 件' }),
    )

    await user.click(screen.getByRole('button', { name: '再取得' }))

    expect(await screen.findByText('取得できました')).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: '不調なフィード 1 件' }),
    ).toBeNull()
  })

  it('再取得しても取得できなければ、まだ取得できないことを表示する', async () => {
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/feeds/3/refetch' && init?.method === 'POST')
        return Response.json({
          kind: 'failing',
          status: 'parse-error',
          errorCount: 4,
          lastError: 'not a feed',
          lastSuccessAt: null,
        })
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [
            {
              id: 3,
              folder_id: null,
              title: 'Blog',
              site_url: null,
              unread: 0,
              health: {
                kind: 'failing',
                status: 'parse-error',
                errorCount: 3,
                lastError: 'not a feed',
                lastSuccessAt: null,
              },
            },
          ],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/status')
        return Response.json({
          lastCronAt: 1_795_229_940_000,
          lastCronError: null,
          enrich: { pending: 0, failed: 0 },
        })
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    renderApp()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: '不調なフィード 1 件' }),
    )

    await user.click(screen.getByRole('button', { name: '再取得' }))

    expect(
      await screen.findByText('再取得しましたが、まだ取得できません。'),
    ).toBeTruthy()
  })

  it('不調の確認から購読解除すると、確認を経てフィードを一覧から外す', async () => {
    let unfiled: unknown[] = [
      {
        id: 3,
        folder_id: null,
        title: 'Blog',
        site_url: null,
        unread: 0,
        health: {
          kind: 'failing',
          status: 'http-error',
          errorCount: 3,
          lastError: 'HTTP 404',
          lastSuccessAt: null,
        },
      },
    ]
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/feeds/3' && init?.method === 'DELETE') {
        unfiled = []
        return Response.json({ removed_entries: 2 })
      }
      if (path === '/api/feeds/3')
        return Response.json({
          id: 3,
          title: 'Blog',
          url: 'https://blog.example/feed',
          folder_id: null,
          entry_count: 2,
        })
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled,
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/status')
        return Response.json({
          lastCronAt: 1_795_229_940_000,
          lastCronError: null,
          enrich: { pending: 0, failed: 0 },
        })
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    renderApp()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: '不調なフィード 1 件' }),
    )
    const panel = screen.getByRole('dialog', { name: '確認が必要な項目' })

    await user.click(within(panel).getByRole('button', { name: '購読解除' }))
    const confirm = screen.getByRole('dialog', { name: '購読を解除' })
    await within(confirm).findByText(/記事 2 件/)
    await user.click(within(confirm).getByRole('button', { name: '購読解除' }))

    await waitFor(() => expect(within(panel).queryByText('Blog')).toBeNull())
  })

  it('翻訳・要約に失敗した記事を再試行すると、次の加工で再試行する件数を表示する', async () => {
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/status/enrich/retry' && init?.method === 'POST')
        return Response.json({ retried: 4 })
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/status')
        return Response.json({
          lastCronAt: 1_795_229_940_000,
          lastCronError: null,
          enrich: { pending: 0, failed: 4 },
        })
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    renderApp()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', {
        name: '翻訳・要約に失敗した記事 4 件',
      }),
    )

    await user.click(screen.getByRole('button', { name: '再試行' }))

    expect(await screen.findByText('4 件を次の加工で再試行します')).toBeTruthy()
  })

  it('巡回が 20 分を超えて完了していなければ、止まっていることと最後に完了した時刻を表示する', async () => {
    vi.stubGlobal('fetch', async (path: string) => {
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/status')
        return Response.json({
          lastCronAt: 1_795_228_500_000,
          lastCronError: null,
          enrich: { pending: 0, failed: 0 },
        })
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    renderApp()
    const user = userEvent.setup()

    await user.click(
      await screen.findByRole('button', { name: '巡回が止まっています' }),
    )

    expect(screen.getByText('最後の巡回は 25 分前に完了しました')).toBeTruthy()
  })
})
