import type { FolderId } from '@feed-reader/shared/subscriptions'
import { api } from './api.ts'
import { RenameDialog } from './RenameDialog.tsx'

export function RenameFolderDialog({
  folderId,
  name,
  onClose,
}: {
  folderId: FolderId
  name: string
  onClose: () => void
}) {
  return (
    <RenameDialog
      label="フォルダ名"
      name={name}
      maxLength={100}
      rename={async next => {
        const result = await api.renameFolder(folderId, next)
        return result.kind === 'conflict' ? 'name-taken' : 'renamed'
      }}
      onClose={onClose}
    />
  )
}
