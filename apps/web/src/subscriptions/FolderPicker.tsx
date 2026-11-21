import type { FolderTree } from '@feed-reader/shared/subscriptions'
import { useId } from 'react'
import type { FolderDraft } from './model.ts'

export function FolderPicker({
  tree,
  draft,
  onChange,
}: {
  tree: FolderTree | undefined
  draft: FolderDraft
  onChange: (draft: FolderDraft) => void
}) {
  const id = useId()
  return (
    <div className="field-row">
      <label className="field-label" htmlFor={id}>
        フォルダ
      </label>
      <select
        id={id}
        className="field"
        value={String(draft.pick)}
        onChange={e => {
          const v = e.target.value
          const folder = tree?.folders.find(f => String(f.id) === v)
          onChange({
            ...draft,
            pick: v === 'none' || v === 'new' ? v : (folder?.id ?? 'none'),
          })
        }}
      >
        <option value="none">なし</option>
        {tree?.folders.map(f => (
          <option key={f.id} value={f.id}>
            {f.name}
          </option>
        ))}
        <option value="new">新しいフォルダ…</option>
      </select>
      {draft.pick === 'new' && (
        <input
          className="field"
          aria-label="新しいフォルダ名"
          placeholder="フォルダ名"
          value={draft.name}
          maxLength={100}
          onChange={e => onChange({ ...draft, name: e.target.value })}
        />
      )}
    </div>
  )
}
