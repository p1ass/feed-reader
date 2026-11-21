import type {
  FeedId,
  FolderChoice,
  FolderId,
} from '@feed-reader/shared/subscriptions'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Modal } from '../ui/Modal.tsx'
import { api } from './api.ts'
import { FolderPicker } from './FolderPicker.tsx'
import { type FolderDraft, toChoice } from './model.ts'
import { treeQuery, useInvalidateAll } from './queries.ts'

export function MoveFeedDialog({
  feedId,
  folderId,
  onClose,
}: {
  feedId: FeedId
  folderId: FolderId | null
  onClose: () => void
}) {
  const { data: tree } = useQuery(treeQuery)
  const invalidate = useInvalidateAll()
  const [draft, setDraft] = useState<FolderDraft>({
    pick: folderId ?? 'none',
    name: '',
  })
  const move = useMutation({
    mutationFn: (folder: FolderChoice) => api.moveFeed(feedId, folder),
    onSuccess: async () => {
      await invalidate()
      onClose()
    },
  })
  const choice = toChoice(draft)
  return (
    <Modal title="フォルダを移動" onClose={onClose}>
      <FolderPicker tree={tree} draft={draft} onChange={setDraft} />
      {move.isError && (
        <p className="modal-message" role="alert">
          移動できませんでした。
        </p>
      )}
      <form method="dialog" className="modal-actions">
        <button type="submit" className="tool">
          キャンセル
        </button>
        <button
          type="button"
          className="tool primary"
          disabled={choice === null || move.isPending}
          onClick={() => choice && move.mutate(choice)}
        >
          移動
        </button>
      </form>
    </Modal>
  )
}
