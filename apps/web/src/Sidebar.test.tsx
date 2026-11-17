import type { FeedId, FolderId } from '@feed-reader/shared'
import type { FolderTree } from '@feed-reader/shared/reader'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Sidebar } from './Sidebar.tsx'

const tree: FolderTree = {
  folders: [
    {
      id: 7 as FolderId,
      name: 'Tech',
      unread: 2,
      feeds: [
        {
          id: 70 as FeedId,
          folder_id: 7 as FolderId,
          title: 'Example Blog',
          site_url: null,
          unread: 2,
          last_fetch_status: 'ok',
          last_error: null,
        },
      ],
    },
  ],
  unfiled: [],
  unread: 2,
  starred: 0,
}

function renderSidebar() {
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
    const first = renderSidebar()
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Techを折りたたむ' }))
    first.unmount()

    renderSidebar()

    expect(screen.getByRole('button', { name: 'Techを開く' })).toHaveProperty(
      'ariaExpanded',
      'false',
    )
  })

  it('a corrupted saved state shows every folder expanded instead of breaking the sidebar', () => {
    localStorage.setItem('feed-reader:collapsed-folders', '[7,')

    renderSidebar()

    expect(
      screen.getByRole('button', { name: 'Techを折りたたむ' }),
    ).toHaveProperty('ariaExpanded', 'true')
  })
})
