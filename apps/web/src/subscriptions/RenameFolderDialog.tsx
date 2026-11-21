import type { FolderId } from '@feed-reader/shared/subscriptions'
import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Modal } from '../ui/Modal.tsx'
import { api } from './api.ts'
import { useInvalidateAll } from './queries.ts'

export function RenameFolderDialog({
  folderId,
  name,
  onClose,
}: {
  folderId: FolderId
  name: string
  onClose: () => void
}) {
  const invalidate = useInvalidateAll()
  const formId = useId()
  const [draft, setDraft] = useState(name)
  const rename = useMutation({
    mutationFn: (next: string) => api.renameFolder(folderId, next),
    onSuccess: async result => {
      if (result.kind === 'conflict') return
      await invalidate()
      onClose()
    },
  })
  const taken = rename.data?.kind === 'conflict'
  const submit = () => {
    if (draft.trim()) rename.mutate(draft.trim())
  }
  return (
    <Modal title="フォルダ名を変更" onClose={onClose}>
      <form id={formId} action={submit}>
        <input
          className="field"
          aria-label="フォルダ名"
          value={draft}
          maxLength={100}
          onChange={e => setDraft(e.target.value)}
          required
          // biome-ignore lint/a11y/noAutofocus: the name field is the only thing to do in this dialog
          autoFocus
        />
      </form>
      {(taken || rename.isError) && (
        <p className="modal-message" role="alert">
          {taken
            ? '同じ名前のフォルダがすでにあります。'
            : '名前を変更できませんでした。'}
        </p>
      )}
      <form method="dialog" className="modal-actions">
        <button type="submit" className="tool">
          キャンセル
        </button>
        <button
          type="submit"
          form={formId}
          className="tool primary"
          disabled={rename.isPending}
        >
          変更
        </button>
      </form>
    </Modal>
  )
}
