import {
  FEED_TITLE_LENGTH,
  type FeedId,
} from '@feed-reader/shared/subscriptions'
import { api } from './api.ts'
import { RenameDialog } from './RenameDialog.tsx'

export function RenameFeedDialog({
  feedId,
  title,
  onClose,
}: {
  feedId: FeedId
  title: string
  onClose: () => void
}) {
  return (
    <RenameDialog
      label="フィード名"
      name={title}
      maxLength={FEED_TITLE_LENGTH}
      rename={async next => {
        await api.renameFeed(feedId, next)
        return 'renamed'
      }}
      onClose={onClose}
    />
  )
}
