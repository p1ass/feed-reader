import type { FolderId } from '@feed-reader/shared'
import type { FolderTree } from '@feed-reader/shared/reader'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Sidebar } from './Sidebar.tsx'

function renderSidebar(tree: FolderTree) {
  return render(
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
    />,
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
