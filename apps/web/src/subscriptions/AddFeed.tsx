import type {
  Discovery,
  FeedCandidate,
  FeedId,
  FolderChoice,
  SubscribeResult,
} from '@feed-reader/shared/subscriptions'
import type { View } from '@feed-reader/shared/views'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { type Route, viewRoute } from '../route/model.ts'
import { navigate } from '../route/navigation.ts'
import { Modal } from '../ui/Modal.tsx'
import { api } from './api.ts'
import { FolderPicker } from './FolderPicker.tsx'
import { type FolderDraft, failureMessage, toChoice } from './model.ts'
import { treeQuery } from './queries.ts'

const goTo = (route: Route, view: View) => navigate(viewRoute(route, view))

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
      await client.invalidateQueries({ queryKey: treeQuery.queryKey })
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
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="add-feed" onClick={() => setOpen(true)}>
        <span aria-hidden="true">＋</span> フィードを追加
      </button>
      {open && <SubscribeDialog route={route} onClose={() => setOpen(false)} />}
    </>
  )
}
