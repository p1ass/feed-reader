import type { FolderId } from '@feed-reader/shared/subscriptions'
import { useMutation } from '@tanstack/react-query'
import { type Route, viewRoute } from '../route/model.ts'
import { navigate } from '../route/navigation.ts'
import { Modal } from '../ui/Modal.tsx'
import { api } from './api.ts'
import { useInvalidateAll } from './queries.ts'

export function DeleteFolderDialog({
  folderId,
  name,
  route,
  onClose,
}: {
  folderId: FolderId
  name: string
  route: Route
  onClose: () => void
}) {
  const invalidate = useInvalidateAll()
  const remove = useMutation({
    mutationFn: () => api.deleteFolder(folderId),
    onSuccess: async () => {
      onClose()
      navigate(viewRoute(route, { kind: 'all' }))
      await invalidate()
    },
  })
  return (
    <Modal title="フォルダを削除" onClose={onClose}>
      <p className="modal-text">空のフォルダ「{name}」を削除します。</p>
      {remove.isError && (
        <p className="modal-message" role="alert">
          削除できませんでした。
        </p>
      )}
      <form method="dialog" className="modal-actions">
        {/* biome-ignore lint/a11y/noAutofocus: a destructive confirmation focuses the safe action */}
        <button type="submit" className="tool" autoFocus>
          キャンセル
        </button>
        <button
          type="button"
          className="tool danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate()}
        >
          削除
        </button>
      </form>
    </Modal>
  )
}
