import type {
  Discovery,
  DiscoveryFailure,
  FeedCandidate,
  FeedId,
  FolderChoice,
  FolderId,
  FolderTree,
  SubscribeResult,
} from '@feed-reader/shared/subscriptions'
import type { View } from '@feed-reader/shared/views'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { api } from '../api.ts'
import { treeQuery } from '../queries.ts'
import { navigate, type Route } from '../route/navigation.ts'

function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <h2 id={titleId} className="modal-title">
        {title}
      </h2>
      {children}
    </dialog>
  )
}

function useOpen() {
  const [open, setOpen] = useState(false)
  return { open, show: () => setOpen(true), hide: () => setOpen(false) }
}

const goTo = (route: Route, view: View) =>
  navigate({ ...route, view, entryId: null, original: false, q: '' })

type FolderDraft = { pick: 'none' | 'new' | FolderId; name: string }

function toChoice(draft: FolderDraft): FolderChoice | null {
  if (draft.pick === 'none') return { kind: 'none' }
  if (draft.pick !== 'new') return { kind: 'existing', id: draft.pick }
  const name = draft.name.trim()
  return name ? { kind: 'new', name } : null
}

function FolderPicker({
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

function failureMessage(failure: DiscoveryFailure) {
  switch (failure.kind) {
    case 'invalid-url':
      return failure.message
    case 'blocked-by-robots':
      return `${failure.url} は robots.txt で巡回が禁止されているため購読できません。`
    case 'fetch-error':
      return `${failure.url} を取得できませんでした (${failure.message})。`
    case 'not-found':
      return `${failure.url} にはフィードが見つかりませんでした。フィードの URL を直接入力してみてください。`
  }
}

function initialPick(discovery: Discovery): string | undefined {
  switch (discovery.kind) {
    case 'feed':
      return discovery.feed.url
    case 'candidates':
      return (
        discovery.candidates.find(c => c.subscribed === null) ??
        discovery.candidates[0]
      )?.url
    case 'invalid-url':
    case 'blocked-by-robots':
    case 'fetch-error':
    case 'not-found':
      return undefined
  }
}

function SubscribeDialog({
  route,
  onClose,
}: {
  route: Route
  onClose: () => void
}) {
  const client = useQueryClient()
  const { data: tree } = useQuery(treeQuery)
  const [url, setUrl] = useState('')
  const [picked, setPicked] = useState<string>()
  const [folder, setFolder] = useState<FolderDraft>(() => ({
    pick: route.view?.kind === 'folder' ? route.view.id : 'none',
    name: '',
  }))
  const discover = useMutation({
    mutationFn: api.discover,
    onSuccess: d => setPicked(initialPick(d)),
  })
  const subscribe = useMutation({
    mutationFn: ({ url, folder }: { url: string; folder: FolderChoice }) =>
      api.subscribe(url, folder),
    onSuccess: async result => {
      if (result.kind !== 'subscribed') return
      await client.invalidateQueries({ queryKey: ['tree'] })
      onClose()
      goTo(route, { kind: 'feed', id: result.feed_id })
    },
  })
  const discovery = discover.data
  const candidates: FeedCandidate[] =
    discovery?.kind === 'feed'
      ? [discovery.feed]
      : discovery?.kind === 'candidates'
        ? discovery.candidates
        : []
  const chosen = candidates.find(c => c.url === picked)
  const choice = toChoice(folder)

  const discoverFeeds = () => {
    subscribe.reset()
    if (url.trim()) discover.mutate(url.trim())
  }
  const open = (id: FeedId) => {
    onClose()
    goTo(route, { kind: 'feed', id })
  }

  return (
    <Modal title="フィードを追加" onClose={onClose}>
      <form className="modal-row" action={discoverFeeds}>
        <input
          className="field"
          type="url"
          inputMode="url"
          aria-label="サイトかフィードの URL"
          placeholder="https://example.com/"
          value={url}
          onChange={e => setUrl(e.target.value)}
          required
          // biome-ignore lint/a11y/noAutofocus: the URL field is the only thing to do in this dialog
          autoFocus
        />
        <button type="submit" className="tool" disabled={discover.isPending}>
          {discover.isPending ? '検索しています…' : '検索'}
        </button>
      </form>
      <DiscoveryView
        discovery={discovery}
        error={discover.isError}
        picked={picked}
        onPick={setPicked}
        onOpen={open}
      />
      {chosen && chosen.subscribed === null && (
        <>
          <FolderPicker tree={tree} draft={folder} onChange={setFolder} />
          <SubscribeOutcome result={subscribe.data} onOpen={open} />
          {subscribe.isError && (
            <p className="modal-message" role="alert">
              購読できませんでした。もう一度試してください。
            </p>
          )}
        </>
      )}
      <form method="dialog" className="modal-actions">
        <button type="submit" className="tool">
          閉じる
        </button>
        {chosen && chosen.subscribed === null && (
          <button
            type="button"
            className="tool primary"
            disabled={choice === null || subscribe.isPending}
            onClick={() =>
              choice && subscribe.mutate({ url: chosen.url, folder: choice })
            }
          >
            {subscribe.isPending ? '購読しています…' : '購読する'}
          </button>
        )}
      </form>
    </Modal>
  )
}

function DiscoveryView({
  discovery,
  error,
  picked,
  onPick,
  onOpen,
}: {
  discovery: Discovery | undefined
  error: boolean
  picked: string | undefined
  onPick: (url: string) => void
  onOpen: (id: FeedId) => void
}) {
  if (error) {
    return (
      <p className="modal-message" role="alert">
        検索できませんでした。もう一度試してください。
      </p>
    )
  }
  if (!discovery) {
    return (
      <p className="modal-hint">
        サイトの URL を入力すると、ページ内のフィードを検索します。
      </p>
    )
  }
  switch (discovery.kind) {
    case 'feed':
      return (
        <div className="candidate" data-single>
          <CandidateLabel candidate={discovery.feed} onOpen={onOpen} />
        </div>
      )
    case 'candidates':
      return (
        <fieldset className="candidates">
          <legend className="modal-hint">
            フィードが {discovery.candidates.length} 件見つかりました
          </legend>
          {discovery.candidates.map(c => (
            <label key={c.url} className="candidate">
              <input
                type="radio"
                name="candidate"
                checked={picked === c.url}
                onChange={() => onPick(c.url)}
              />
              <CandidateLabel candidate={c} onOpen={onOpen} />
            </label>
          ))}
        </fieldset>
      )
    case 'invalid-url':
    case 'blocked-by-robots':
    case 'fetch-error':
    case 'not-found':
      return (
        <p className="modal-message" role="alert">
          {failureMessage(discovery)}
        </p>
      )
  }
}

function CandidateLabel({
  candidate,
  onOpen,
}: {
  candidate: FeedCandidate
  onOpen: (id: FeedId) => void
}) {
  const subscribed = candidate.subscribed
  return (
    <span className="candidate-text">
      <span className="candidate-title">
        {candidate.title || '(タイトルなし)'}
      </span>
      <span className="candidate-url">{candidate.url}</span>
      {subscribed !== null && (
        <span className="candidate-note">
          購読済みです。
          <button
            type="button"
            className="link-button"
            onClick={() => onOpen(subscribed)}
          >
            開く
          </button>
        </span>
      )}
    </span>
  )
}

function SubscribeOutcome({
  result,
  onOpen,
}: {
  result: SubscribeResult | undefined
  onOpen: (id: FeedId) => void
}) {
  if (!result) return null
  switch (result.kind) {
    case 'subscribed':
      return null
    case 'duplicate':
      return (
        <p className="modal-message" role="alert">
          「{result.title}」はすでに購読しています。
          <button
            type="button"
            className="link-button"
            onClick={() => onOpen(result.feed_id)}
          >
            開く
          </button>
        </p>
      )
    case 'invalid-url':
    case 'blocked-by-robots':
    case 'fetch-error':
    case 'not-found':
      return (
        <p className="modal-message" role="alert">
          {failureMessage(result)}
        </p>
      )
  }
}

export function AddFeedButton({ route }: { route: Route }) {
  const dialog = useOpen()
  return (
    <>
      <button type="button" className="add-feed" onClick={dialog.show}>
        <span aria-hidden="true">＋</span> フィードを追加
      </button>
      {dialog.open && <SubscribeDialog route={route} onClose={dialog.hide} />}
    </>
  )
}

function useInvalidateAll() {
  const client = useQueryClient()
  return () => {
    client.removeQueries({ queryKey: ['feed-settings'] })
    return client.invalidateQueries()
  }
}

function MoveFeedDialog({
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
  const settings = useQuery({
    queryKey: ['feed-settings', feedId],
    queryFn: () => api.feedSettings(feedId),
    staleTime: 0,
  })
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

function RenameFolderDialog({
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

function DeleteFolderDialog({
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
      goTo(route, { kind: 'all' })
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

type ActionDialog = 'move' | 'unsubscribe' | 'rename' | 'delete-folder'

type ViewAction = {
  label: string
  danger?: boolean
  run: () => void
}

export function useViewActions(view: View, route: Route) {
  const { data: tree } = useQuery(treeQuery)
  const [dialog, setDialog] = useState<ActionDialog | null>(null)
  const close = () => setDialog(null)
  const action = (kind: ActionDialog, label: string, danger = false) => ({
    label,
    danger,
    run: () => setDialog(kind),
  })
  const none = { items: [] as ViewAction[], dialog: null }
  switch (view.kind) {
    case 'all':
    case 'starred':
    case 'liked':
      return none
    case 'feed': {
      const feed = [
        ...(tree?.folders.flatMap(f => f.feeds) ?? []),
        ...(tree?.unfiled ?? []),
      ].find(f => f.id === view.id)
      if (!feed) return none
      return {
        items: [
          action('move', 'フォルダを移動'),
          action('unsubscribe', '購読解除', true),
        ],
        dialog: (
          <>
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
            ? [action('delete-folder', 'フォルダを削除', true)]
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
