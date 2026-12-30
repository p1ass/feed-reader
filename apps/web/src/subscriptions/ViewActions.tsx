import type { View } from '@feed-reader/shared/views'
import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import type { Route } from '../route/model.ts'
import type { MenuItem } from '../ui/OverflowMenu.tsx'
import { DeleteFolderDialog } from './DeleteFolderDialog.tsx'
import { MoveFeedDialog } from './MoveFeedDialog.tsx'
import { allFeeds } from './model.ts'
import { treeQuery } from './queries.ts'
import { RenameFeedDialog } from './RenameFeedDialog.tsx'
import { RenameFolderDialog } from './RenameFolderDialog.tsx'
import { UnsubscribeDialog } from './UnsubscribeDialog.tsx'

type ActionDialog = 'move' | 'unsubscribe' | 'rename' | 'delete-folder'

export function useViewActions(view: View, route: Route) {
  const { data: tree } = useQuery(treeQuery)
  const [dialog, setDialog] = useState<ActionDialog | null>(null)
  const close = () => setDialog(null)
  const action = (
    kind: ActionDialog,
    label: string,
    tone?: MenuItem['tone'],
  ): MenuItem => ({ label, tone, run: () => setDialog(kind) })
  const none: { items: MenuItem[]; dialog: ReactNode } = {
    items: [],
    dialog: null,
  }
  switch (view.kind) {
    case 'all':
    case 'starred':
    case 'liked':
      return none
    case 'feed': {
      const feed = allFeeds(tree).find(f => f.id === view.id)
      if (!feed) return none
      return {
        items: [
          action('rename', '名前を変更'),
          action('move', 'フォルダを移動'),
          action('unsubscribe', '購読解除', 'danger'),
        ],
        dialog: (
          <>
            {dialog === 'rename' && (
              <RenameFeedDialog
                feedId={feed.id}
                title={feed.title}
                onClose={close}
              />
            )}
            {dialog === 'move' && (
              <MoveFeedDialog
                feedId={feed.id}
                folderId={feed.folder_id}
                onClose={close}
              />
            )}
            {dialog === 'unsubscribe' && (
              <UnsubscribeDialog
                feedId={feed.id}
                title={feed.title}
                route={route}
                onClose={close}
              />
            )}
          </>
        ),
      }
    }
    case 'folder': {
      const folder = tree?.folders.find(f => f.id === view.id)
      if (!folder) return none
      return {
        items: [
          action('rename', '名前を変更'),
          ...(folder.feeds.length === 0
            ? [action('delete-folder', 'フォルダを削除', 'danger')]
            : []),
        ],
        dialog: (
          <>
            {dialog === 'rename' && (
              <RenameFolderDialog
                folderId={folder.id}
                name={folder.name}
                onClose={close}
              />
            )}
            {dialog === 'delete-folder' && (
              <DeleteFolderDialog
                folderId={folder.id}
                name={folder.name}
                route={route}
                onClose={close}
              />
            )}
          </>
        ),
      }
    }
  }
}
