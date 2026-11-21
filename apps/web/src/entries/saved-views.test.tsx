import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

function stubEntriesApi() {
  const entryRequests: string[] = []
  vi.stubGlobal('fetch', async (path: string) => {
    if (path === '/api/tree')
      return Response.json({
        folders: [],
        unfiled: [],
        unread: 0,
        starred: 1,
        liked: 1,
      })
    if (path.startsWith('/api/entries?')) {
      entryRequests.push(path)
      return Response.json({
        entries: [
          {
            id: 101,
            feed_id: 10,
            feed_title: 'Example Blog',
            url: 'https://blog.example.com/101',
            title: '読み終えた記事',
            title_ja: null,
            excerpt: null,
            thumbnail_url: null,
            sort_at: 1_767_225_600_000,
            read: true,
            starred: true,
            liked: true,
          },
        ],
        next: null,
        as_of: 0,
      })
    }
    throw new Error(`unexpected request ${path}`)
  })
  return entryRequests
}

function renderAppAt(url: string) {
  history.replaceState(null, '', url)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>,
  )
}

describe('保存済みといいねの一覧', () => {
  it.each([
    ['保存済み', '/starred?unread=1'],
    ['いいね', '/liked?unread=1'],
  ])(
    '未読のみを有効にしていても%sの一覧には既読の記事を表示する',
    async (_, url) => {
      const entryRequests = stubEntriesApi()

      renderAppAt(url)

      await screen.findByText('読み終えた記事')
      expect(entryRequests.join()).not.toContain('unread=1')
    },
  )

  it.each([
    ['保存済み', '/starred'],
    ['いいね', '/liked'],
  ])(
    '%sの一覧の表示メニューには未読のみの切り替えを出さない',
    async (_, url) => {
      stubEntriesApi()

      renderAppAt(url)

      await screen.findByText('読み終えた記事')
      expect(
        screen.queryByRole('switch', { name: '未読のみ', hidden: true }),
      ).toBeNull()
    },
  )

  it.each([
    ['保存済み', '/starred?mode=edition'],
    ['いいね', '/liked?mode=edition'],
  ])('ダイジェストを指定して%sを開いても一覧で表示する', async (_, url) => {
    stubEntriesApi()

    renderAppAt(url)

    await screen.findByText('読み終えた記事')
    expect(screen.queryByRole('button', { name: /スキップ/ })).toBeNull()
  })

  it.each([
    ['保存済み', '/starred'],
    ['いいね', '/liked'],
  ])('%sの一覧にはダイジェストへの切り替えを出さない', async (_, url) => {
    stubEntriesApi()

    renderAppAt(url)

    await screen.findByText('読み終えた記事')
    expect(screen.queryByRole('link', { name: 'ダイジェスト' })).toBeNull()
  })

  it('すべての一覧にはダイジェストへの切り替えを出す', async () => {
    stubEntriesApi()

    renderAppAt('/all')

    await screen.findByText('読み終えた記事')
    expect(screen.getByRole('link', { name: 'ダイジェスト' })).toBeTruthy()
  })

  it.each([
    ['保存済み', '/starred'],
    ['いいね', '/liked'],
  ])('%sの一覧では既読の記事を既読の見た目にしない', async (_, url) => {
    stubEntriesApi()

    renderAppAt(url)

    const title = await screen.findByText('読み終えた記事')
    expect(title.closest('.entry')?.hasAttribute('data-read')).toBe(false)
  })

  it('すべての一覧では既読の記事を既読の見た目にする', async () => {
    stubEntriesApi()

    renderAppAt('/all')

    const title = await screen.findByText('読み終えた記事')
    expect(title.closest('.entry')?.hasAttribute('data-read')).toBe(true)
  })

  it('未読のみを有効にしたすべての一覧では未読の記事だけを取得する', async () => {
    const entryRequests = stubEntriesApi()

    renderAppAt('/all?unread=1')

    await screen.findByText('読み終えた記事')
    expect(entryRequests.join()).toContain('unread=1')
    expect(
      screen.getByRole('switch', { name: '未読のみ', hidden: true }),
    ).toBeTruthy()
  })
})
