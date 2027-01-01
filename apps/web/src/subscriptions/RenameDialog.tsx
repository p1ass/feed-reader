import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Modal } from '../ui/Modal.tsx'
import { useInvalidateAll } from './queries.ts'

export type RenameOutcome = 'renamed' | 'name-taken'

export function RenameDialog({
  label,
  name,
  maxLength,
  rename,
  onClose,
}: {
  label: 'フォルダ名' | 'フィード名'
  name: string
  maxLength: number
  rename: (name: string) => Promise<RenameOutcome>
  onClose: () => void
}) {
  const invalidate = useInvalidateAll()
  const formId = useId()
  const [draft, setDraft] = useState(name)
  const mutation = useMutation({
    mutationFn: rename,
    onSuccess: async outcome => {
      if (outcome === 'name-taken') return
      await invalidate()
      onClose()
    },
  })
  const taken = mutation.data === 'name-taken'
  const submit = () => {
    if (draft.trim()) mutation.mutate(draft.trim())
  }
  return (
    <Modal title={`${label}を変更`} onClose={onClose}>
      <form id={formId} action={submit}>
        <input
          className="field"
          aria-label={label}
          value={draft}
          maxLength={maxLength}
          onChange={e => setDraft(e.target.value)}
          required
          // biome-ignore lint/a11y/noAutofocus: the name field is the only thing to do in this dialog
          autoFocus
        />
      </form>
      {(taken || mutation.isError) && (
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
          disabled={mutation.isPending}
        >
          変更
        </button>
      </form>
    </Modal>
  )
}
