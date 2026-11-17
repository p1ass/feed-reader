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

describe('Sidebar folders', () => {
  it('a collapsed folder stays collapsed after a reload', async () => {
    const tree: FolderTree = {
      folders: [{ id: 7 as FolderId, name: 'Tech', unread: 0, feeds: [] }],
      unfiled: [],
      unread: 0,
      starred: 0,
    }
    const first = renderSidebar(tree)
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Techを折りたたむ' }))
    first.unmount()

    renderSidebar(tree)

    expect(screen.getByRole('button', { name: 'Techを開く' })).toHaveProperty(
      'ariaExpanded',
      'false',
    )
  })

  it('a corrupted saved state shows every folder expanded instead of breaking the sidebar', () => {
    localStorage.setItem('feed-reader:collapsed-folders', '[7,')

    renderSidebar({
      folders: [{ id: 7 as FolderId, name: 'Tech', unread: 0, feeds: [] }],
      unfiled: [],
      unread: 0,
      starred: 0,
    })

    expect(
      screen.getByRole('button', { name: 'Techを折りたたむ' }),
    ).toHaveProperty('ariaExpanded', 'true')
  })
})
