import type { FeedId } from '@feed-reader/shared/subscriptions'
import type { View } from '@feed-reader/shared/views'
import { useMutation, useQuery } from '@tanstack/react-query'
import { type Route, viewRoute } from '../route/model.ts'
import { navigate } from '../route/navigation.ts'
import { Modal } from '../ui/Modal.tsx'
import { api } from './api.ts'
import { feedSettingsQuery, useInvalidateAll } from './queries.ts'

const goTo = (route: Route, view: View) => navigate(viewRoute(route, view))

export function UnsubscribeDialog({
  feedId,
  title,
  route,
  onClose,
}: {
  feedId: FeedId
  title: string
  route: Route
  onClose: () => void
}) {
  const settings = useQuery(feedSettingsQuery(feedId))
  const invalidate = useInvalidateAll()
  const remove = useMutation({
    mutationFn: () => api.unsubscribe(feedId),
    onSuccess: async () => {
      onClose()
      if (route.view?.kind === 'feed' && route.view.id === feedId) {
        goTo(route, { kind: 'all' })
      }
      await invalidate()
    },
  })
  const count = settings.data?.entry_count
  return (
    <Modal title="購読を解除" onClose={onClose}>
      <p className="modal-text">
        「{title}」の購読を解除します。
        {count === undefined
          ? '記事の件数を確認しています…'
          : `記事 ${count} 件と、その保存やいいね、既読の記録も削除します。元に戻せません。`}
      </p>
      {settings.data && <p className="candidate-url">{settings.data.url}</p>}
      {remove.isError && (
        <p className="modal-message" role="alert">
          購読を解除できませんでした。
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
          disabled={count === undefined || remove.isPending}
          onClick={() => remove.mutate()}
        >
          購読解除
        </button>
      </form>
    </Modal>
  )
}
