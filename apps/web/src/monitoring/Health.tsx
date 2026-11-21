import type { FeedHealth } from '@feed-reader/shared/crawl'
import {
  type AppStatus,
  type CronState,
  cronState,
} from '@feed-reader/shared/monitoring'
import type {
  FeedId,
  FeedNode,
  FolderTree,
} from '@feed-reader/shared/subscriptions'
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../api.ts'
import { treeQuery } from '../queries.ts'
import type { Route } from '../route/navigation.ts'
import { UnsubscribeDialog } from '../subscriptions/Subscriptions.tsx'
import { FeedIcon } from '../ui/FeedIcon.tsx'
import { relativeTime, useNow } from '../ui/time.ts'

type Failing = Extract<FeedHealth, { kind: 'failing' }>

export function failureReason(health: Failing) {
  switch (health.status) {
    case 'http-error':
      return health.lastError
        ? `フィードを取得できません (${health.lastError})`
        : 'フィードを取得できません'
    case 'network-error':
      return 'サイトに接続できません'
    case 'parse-error':
      return 'フィードの形式を読み取れません'
    case 'robots-disallowed':
      return 'robots.txt で取得が禁止されています'
  }
}

const statusQuery = queryOptions({
  queryKey: ['status'],
  queryFn: api.status,
  staleTime: 60_000,
})

const allFeeds = (tree: FolderTree | undefined) => [
  ...(tree?.folders.flatMap(f => f.feeds) ?? []),
  ...(tree?.unfiled ?? []),
]

const failingFeeds = (tree: FolderTree | undefined) =>
  allFeeds(tree).filter(f => f.health.kind === 'failing')

function noticeLabel(
  cron: CronState | null,
  failing: number,
  enrichFailed: number,
) {
  if (cron?.kind === 'stale') return '巡回が止まっています'
  if (cron?.kind === 'failed') return '巡回でエラーが発生しました'
  if (failing > 0) return `不調なフィード ${failing} 件`
  if (enrichFailed > 0) return `翻訳・要約に失敗した記事 ${enrichFailed} 件`
  return null
}

export function HealthNotice({
  tree,
  route,
}: {
  tree: FolderTree | undefined
  route: Route
}) {
  const now = useNow()
  const { data: status } = useQuery(statusQuery)
  const [open, setOpen] = useState(false)
  const [unsubscribing, setUnsubscribing] = useState<FeedNode | null>(null)
  const cron = status ? cronState(status, now) : null
  const label = noticeLabel(
    cron,
    failingFeeds(tree).length,
    status?.enrich.failed ?? 0,
  )
  return (
    <>
      {label && (
        <button
          type="button"
          className="health-notice"
          onClick={() => setOpen(true)}
        >
          <span className="feed-error" aria-hidden="true" />
          <span className="health-notice-label">{label}</span>
          <span aria-hidden="true">›</span>
        </button>
      )}
      {open && (
        <HealthDialog
          tree={tree}
          status={status}
          cron={cron}
          now={now}
          onUnsubscribe={setUnsubscribing}
          onClose={() => setOpen(false)}
        />
      )}
      {unsubscribing && (
        <UnsubscribeDialog
          feedId={unsubscribing.id}
          title={unsubscribing.title}
          route={route}
          onClose={() => setUnsubscribing(null)}
        />
      )}
    </>
  )
}

function HealthDialog({
  tree,
  status,
  cron,
  now,
  onUnsubscribe,
  onClose,
}: {
  tree: FolderTree | undefined
  status: AppStatus | undefined
  cron: CronState | null
  now: number
  onUnsubscribe: (feed: FeedNode) => void
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [openedWith] = useState(() => ({
    feeds: failingFeeds(tree).map(f => f.id),
    enrich: (status?.enrich.failed ?? 0) > 0,
  }))
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])
  const shownIds = new Set([
    ...openedWith.feeds,
    ...failingFeeds(tree).map(f => f.id),
  ])
  const feeds = allFeeds(tree).filter(f => shownIds.has(f.id))
  const enrichFailed = status?.enrich.failed ?? 0
  const showCron = cron !== null && cron.kind !== 'ok'
  const showEnrich = openedWith.enrich || enrichFailed > 0
  return (
    <dialog
      ref={ref}
      className="modal health-panel"
      aria-labelledby={titleId}
      onClose={onClose}
    >
      <h2 id={titleId} className="modal-title">
        確認が必要な項目
      </h2>
      <div className="health-body">
        {showCron && <CronSection cron={cron} now={now} />}
        {feeds.length > 0 && (
          <section className="health-section">
            <h3 className="health-heading">不調なフィード</h3>
            <ul className="health-list">
              {feeds.map(feed => (
                <FailingFeedRow
                  key={feed.id}
                  feed={feed}
                  now={now}
                  onUnsubscribe={() => onUnsubscribe(feed)}
                />
              ))}
            </ul>
          </section>
        )}
        {showEnrich && <EnrichSection failed={enrichFailed} />}
        {!showCron && feeds.length === 0 && !showEnrich && (
          <p className="modal-hint">確認が必要な項目はありません。</p>
        )}
      </div>
      <form method="dialog" className="modal-actions">
        <button type="submit" className="tool primary">
          閉じる
        </button>
      </form>
    </dialog>
  )
}

function CronSection({
  cron,
  now,
}: {
  cron: Exclude<CronState, { kind: 'ok' }>
  now: number
}) {
  return (
    <section className="health-section health-row">
      <div className="health-text">
        <p className="health-title">
          {cron.kind === 'stale'
            ? '巡回が止まっています'
            : '巡回でエラーが発生しました'}
        </p>
        <p className="health-detail">
          {cron.kind === 'failed'
            ? cron.error
            : cron.lastCronAt === null
              ? '巡回の記録がまだありません'
              : `最後の巡回は ${relativeTime(cron.lastCronAt, now)}に完了しました`}
        </p>
      </div>
    </section>
  )
}

function withHealth(tree: FolderTree, id: FeedId, health: FeedHealth) {
  const update = (feed: FeedNode) =>
    feed.id === id ? { ...feed, health } : feed
  return {
    ...tree,
    folders: tree.folders.map(folder => ({
      ...folder,
      feeds: folder.feeds.map(update),
    })),
    unfiled: tree.unfiled.map(update),
  }
}

function sinceLastSuccess(health: Failing, now: number) {
  return health.lastSuccessAt === null
    ? '一度も取得できていません'
    : `${relativeTime(health.lastSuccessAt, now)}から取得できていません`
}

function FailingFeedRow({
  feed,
  now,
  onUnsubscribe,
}: {
  feed: FeedNode
  now: number
  onUnsubscribe: () => void
}) {
  const client = useQueryClient()
  const refetch = useMutation({
    mutationFn: () => api.refetchFeed(feed.id),
    onSuccess: health => {
      client.setQueryData<FolderTree>(
        treeQuery.queryKey,
        tree => tree && withHealth(tree, feed.id, health),
      )
      void client.invalidateQueries({ queryKey: treeQuery.queryKey })
    },
  })
  const { health } = feed
  const outcome = refetch.isError
    ? '再取得できませんでした。'
    : refetch.isSuccess && health.kind === 'failing'
      ? '再取得しましたが、まだ取得できません。'
      : ''
  return (
    <li className="health-row">
      <FeedIcon feedId={feed.id} title={feed.title} />
      <div className="health-text">
        <p className="health-title">{feed.title}</p>
        {health.kind === 'failing' ? (
          <>
            <p className="health-reason">{failureReason(health)}</p>
            <p className="health-detail">{sinceLastSuccess(health, now)}</p>
          </>
        ) : (
          <>
            <p className="health-fixed">取得できました</p>
            <p className="health-detail">次回から通常どおり巡回します</p>
          </>
        )}
        <p className="health-outcome" role="status">
          {outcome}
        </p>
      </div>
      {health.kind === 'failing' && (
        <div className="health-actions">
          <button
            type="button"
            className="tool"
            disabled={refetch.isPending}
            onClick={() => refetch.mutate()}
          >
            {refetch.isPending ? '取得しています…' : '再取得'}
          </button>
          <button
            type="button"
            className="tool danger-quiet"
            onClick={onUnsubscribe}
          >
            購読解除
          </button>
        </div>
      )}
    </li>
  )
}

function EnrichSection({ failed }: { failed: number }) {
  const client = useQueryClient()
  const retry = useMutation({
    mutationFn: api.retryEnrich,
    onSuccess: () => client.invalidateQueries({ queryKey: ['status'] }),
  })
  return (
    <section className="health-section health-row">
      <div className="health-text">
        {retry.isSuccess ? (
          <p className="health-fixed">
            {retry.data.retried} 件を次の加工で再試行します
          </p>
        ) : (
          <p className="health-title">翻訳・要約に失敗した記事 {failed} 件</p>
        )}
        <p className="health-outcome" role="status">
          {retry.isError ? '再試行を依頼できませんでした。' : ''}
        </p>
      </div>
      {!retry.isSuccess && (
        <div className="health-actions">
          <button
            type="button"
            className="tool"
            disabled={retry.isPending}
            onClick={() => retry.mutate()}
          >
            {retry.isPending ? '依頼しています…' : '再試行'}
          </button>
        </div>
      )}
    </section>
  )
}
