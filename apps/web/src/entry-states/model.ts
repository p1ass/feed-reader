import type {
  EntryState,
  EntryStatePatch,
} from '@feed-reader/shared/entry-states'

type Flag = keyof EntryState

const failureMessages = {
  starred: { on: '保存できませんでした', off: '保存を取り消せませんでした' },
  liked: { on: 'いいねできませんでした', off: 'いいねを取り消せませんでした' },
  read: { on: '既読にできませんでした', off: '未読に戻せませんでした' },
} as const satisfies Record<Flag, { on: string; off: string }>

const failurePriority = ['starred', 'liked', 'read'] as const satisfies Flag[]

export function stateFailure(patch: EntryStatePatch) {
  const flag = failurePriority.find(f => patch[f] !== undefined) ?? 'read'
  return failureMessages[flag][patch[flag] ? 'on' : 'off']
}
