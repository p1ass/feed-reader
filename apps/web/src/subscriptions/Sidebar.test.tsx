import type {
  FeedId,
  FolderId,
  FolderTree,
} from '@feed-reader/shared/subscriptions'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Sidebar } from './Sidebar.tsx'

function renderSidebar(tree: FolderTree) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Sidebar
        tree={tree}
        route={{
          view: null,
          entryId: null,
          mode: 'list',
          unread: false,
          sort: 'newest',
          original: false,
          q: '',
        }}
        current={{ kind: 'all' }}
        open
        onClose={() => {}}
      />
    </QueryClientProvider>,
  )
}

describe('サイドバーのフォルダ', () => {
  it('折りたたんだフォルダは再読み込みしても折りたたまれたまま', async () => {
    const tree: FolderTree = {
      folders: [{ id: 7 as FolderId, name: 'Tech', unread: 0, feeds: [] }],
      unfiled: [],
      unread: 0,
      starred: 0,
      liked: 0,
    }
    const first = renderSidebar(tree)
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Techを折りたたむ' }))
    first.unmount()

    renderSidebar(tree)

    expect(
      screen.getByRole('button', { name: 'Techを展開する' }),
    ).toHaveProperty('ariaExpanded', 'false')
  })

  it('保存した状態が壊れていてもサイドバーは壊れず、すべてのフォルダを展開して表示する', () => {
    localStorage.setItem('feed-reader:collapsed-folders', '[7,')

    renderSidebar({
      folders: [{ id: 7 as FolderId, name: 'Tech', unread: 0, feeds: [] }],
      unfiled: [],
      unread: 0,
      starred: 0,
      liked: 0,
    })

    expect(
      screen.getByRole('button', { name: 'Techを折りたたむ' }),
    ).toHaveProperty('ariaExpanded', 'true')
  })
})

describe('サイドバーの不調なフィード', () => {
  it('不調なフィードには取得できない理由を平易な言葉で添える', () => {
    renderSidebar({
      folders: [],
      unfiled: [
        {
          id: 3 as FeedId,
          folder_id: null,
          title: 'Blog',
          site_url: null,
          unread: 0,
          health: {
            kind: 'failing',
            status: 'http-error',
            errorCount: 3,
            lastError: 'HTTP 410',
            lastSuccessAt: null,
          },
        },
      ],
      unread: 0,
      starred: 0,
      liked: 0,
    })

    expect(
      screen.getByRole('img', { name: 'フィードを取得できません (HTTP 410)' }),
    ).toBeTruthy()
  })

  it('折りたたんだフォルダに不調なフィードがあるとフォルダの行に印を付ける', async () => {
    renderSidebar({
      folders: [
        {
          id: 7 as FolderId,
          name: 'Tech',
          unread: 0,
          feeds: [
            {
              id: 3 as FeedId,
              folder_id: 7 as FolderId,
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
        },
      ],
      unfiled: [],
      unread: 0,
      starred: 0,
      liked: 0,
    })

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Techを折りたたむ' }))

    expect(
      screen.getByRole('img', { name: '不調なフィードがあります' }),
    ).toBeTruthy()
  })
})

describe('サイドバーの設定', () => {
  it('設定パネルで切り替えたスクロールで既読は再読み込みしても保持される', async () => {
    const tree: FolderTree = {
      folders: [],
      unfiled: [],
      unread: 0,
      starred: 0,
      liked: 0,
    }
    const first = renderSidebar(tree)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '設定' }))
    await user.click(
      screen.getByRole('switch', { name: 'スクロールで既読', hidden: true }),
    )
    first.unmount()

    renderSidebar(tree)

    expect(
      screen.getByRole('switch', { name: 'スクロールで既読', hidden: true }),
    ).toHaveProperty('checked', false)
  })
})

describe('テーマ', () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme
  })

  it('別のタブでテーマをダークに変えると、このタブもダークに切り替わる', () => {
    renderSidebar({
      folders: [],
      unfiled: [],
      unread: 0,
      starred: 0,
      liked: 0,
    })

    act(() =>
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'feed-reader:theme',
          newValue: 'dark',
        }),
      ),
    )

    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(
      screen.getByRole('radio', { name: 'ダーク', hidden: true }),
    ).toHaveProperty('checked', true)
  })
})

describe('フォルダの並び替え', () => {
  const folder = (id: number, name: string) => ({
    id: id as FolderId,
    name,
    unread: 0,
    feeds: [],
  })
  const treeOf = (folders: FolderTree['folders']): FolderTree => ({
    folders,
    unfiled: [],
    unread: 0,
    starred: 0,
    liked: 0,
  })

  function renderWithClient(tree: FolderTree) {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <Sidebar
          tree={tree}
          route={{
            view: null,
            entryId: null,
            mode: 'list',
            unread: false,
            sort: 'newest',
            original: false,
            q: '',
          }}
          current={{ kind: 'all' }}
          open
          onClose={() => {}}
        />
      </QueryClientProvider>,
    )
  }

  const orderedNames = () =>
    within(screen.getByRole('dialog', { name: 'フォルダの並び替え' }))
      .getAllByRole('listitem')
      .map(row => row.querySelector('.folder-order-name')?.textContent)

  afterEach(() => vi.unstubAllGlobals())

  it('上へ移動すると移動後の全フォルダの順序を送信する', async () => {
    const sent: unknown[] = []
    let server = treeOf([
      folder(1, 'Tech'),
      folder(2, 'News'),
      folder(3, 'Blog'),
    ])
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/tree') return Response.json(server)
      sent.push(JSON.parse(String(init?.body)))
      server = treeOf([folder(1, 'Tech'), folder(3, 'Blog'), folder(2, 'News')])
      return new Response(null, { status: 204 })
    })
    renderWithClient(server)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '設定' }))
    await user.click(
      screen.getByRole('button', { name: 'フォルダの並び替え', hidden: true }),
    )
    await screen.findByRole('button', { name: 'Blogを上へ移動' })

    await user.click(screen.getByRole('button', { name: 'Blogを上へ移動' }))

    await waitFor(() => expect(sent).toEqual([{ ids: [1, 3, 2] }]))
  })

  it('保存の完了を待たずに一覧の順序が変わる', async () => {
    const tree = treeOf([folder(1, 'Tech'), folder(2, 'News')])
    vi.stubGlobal('fetch', (path: string) =>
      path === '/api/tree'
        ? Promise.resolve(Response.json(tree))
        : new Promise(() => {}),
    )
    renderWithClient(tree)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '設定' }))
    await user.click(
      screen.getByRole('button', { name: 'フォルダの並び替え', hidden: true }),
    )
    await screen.findByRole('button', { name: 'Newsを上へ移動' })

    await user.click(screen.getByRole('button', { name: 'Newsを上へ移動' }))

    expect(orderedNames()).toEqual(['News', 'Tech'])
  })

  it('保存に失敗すると元の順序に戻し、失敗を知らせる', async () => {
    const tree = treeOf([folder(1, 'Tech'), folder(2, 'News')])
    let online = true
    vi.stubGlobal('fetch', async () => {
      if (!online) throw new TypeError('Failed to fetch')
      return Response.json(tree)
    })
    renderWithClient(tree)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: '設定' }))
    await user.click(
      screen.getByRole('button', { name: 'フォルダの並び替え', hidden: true }),
    )
    await screen.findByRole('button', { name: 'Newsを上へ移動' })
    online = false

    await user.click(screen.getByRole('button', { name: 'Newsを上へ移動' }))

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      '並び順を保存できなかったため、元の順序に戻しました。',
    )
    expect(orderedNames()).toEqual(['Tech', 'News'])
  })
})
