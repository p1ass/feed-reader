import { displayTitle, type EntryId } from '@feed-reader/shared/entries'
import { listScope, type View, viewPath } from '@feed-reader/shared/views'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { api } from '../api.ts'
import { markPassedRead, useSetEntryState } from '../queries.ts'
import {
  type DigestLayout,
  digestSizes,
  useDigestLayout,
  useDigestSize,
  useIsWide,
} from '../storage.ts'
import { useKeys } from '../ui/keys.ts'
import { notifyRetry } from '../ui/Notice.tsx'
import { Deck } from './Deck.tsx'
import { FrontPage, frontLayouts } from './FrontPage.tsx'
import {
  type DecisionKind,
  digestSessions,
  isDone,
  type Session,
  settledIds,
  useDigestSession,
} from './session.ts'

const layoutLabels = [
  ['deck', 'デッキ'],
  ['front', '一面'],
] as const satisfies readonly (readonly [DigestLayout, string])[]

function formatDuration(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000))
  if (s < 60) return `${s}秒`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}分${s % 60}秒` : `${Math.floor(m / 60)}時間${m % 60}分`
}

function Progress({ session }: { session: Session }) {
  const total = session.entries.length
  const done = session.entries.filter(e => isDone(session, e)).length
  const left = total - done
  return (
    <>
      <div
        className="digest-bar"
        role="progressbar"
        aria-label="ダイジェストの進捗"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <i style={{ transform: `scaleX(${total ? done / total : 0})` }} />
      </div>
      <span className="digest-count">
        {done} / {total}件
      </span>
      <span className="digest-left">{left > 0 ? `残り ${left} 件` : ''}</span>
    </>
  )
}

function EndScreen({
  session,
  active,
  onMore,
  onUndo,
}: {
  session: Session
  active: boolean
  onMore: () => void
  onUndo: (() => void) | null
}) {
  useKeys(active && onUndo ? { arrowleft: onUndo, z: onUndo } : {})
  const [finishedAt] = useState(() => Date.now())
  const count = (kind: DecisionKind) =>
    session.decisions.filter(d => d.kind === kind).length
  const decided = new Set(session.decisions.map(d => d.id))
  const onFront = session.flipped.filter(id => !decided.has(id)).length
  const kept = session.entries.filter(e => e.starred || e.liked)
  return (
    <div className="digest-end">
      <div className="digest-end-card">
        <h2>すべて確認しました</h2>
        <p>
          {session.entries.length}件を{' '}
          {formatDuration(finishedAt - session.startedAt)}で読み終えました。
        </p>
        <dl className="digest-tally">
          <div>
            <dt>スキップ</dt>
            <dd>{count('skip')}</dd>
          </div>
          <div>
            <dt>保存</dt>
            <dd>{count('save')}</dd>
          </div>
          <div>
            <dt>いいね</dt>
            <dd>{count('like')}</dd>
          </div>
          <div>
            <dt>一面で既読</dt>
            <dd>{onFront}</dd>
          </div>
        </dl>
        {kept.length > 0 && (
          <ul className="digest-kept" aria-label="保存といいねをした記事">
            {kept.map(e => (
              <li key={e.id}>
                <span aria-hidden="true" data-liked={e.liked || undefined}>
                  {e.liked ? '♥' : '★'}
                </span>
                {displayTitle(e) || '(無題)'}
              </li>
            ))}
          </ul>
        )}
        <div className="digest-end-actions">
          {onUndo && (
            <button type="button" className="tool" onClick={onUndo}>
              ← 最後の1枚に戻る
            </button>
          )}
          <button type="button" className="tool primary" onClick={onMore}>
            次の {session.size} 件
          </button>
        </div>
      </div>
    </div>
  )
}

function FrontPages({
  session,
  active,
  view,
}: {
  session: Session
  active: boolean
  view: View
}) {
  const wide = useIsWide()
  const layout = wide ? frontLayouts.wide : frontLayouts.narrow
  const candidates = session.entries
    .filter(e => !isDone(session, e))
    .map(e => e.id)
  const arrangement = useQuery({
    queryKey: [
      'front-page',
      session.view,
      session.startedAt,
      session.page,
      layout.size,
    ],
    queryFn: () => api.frontPage({ ids: candidates, ...layout }),
    enabled: candidates.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  })
  if (!arrangement.data && candidates.length === 0) return null
  if (arrangement.isError)
    return (
      <div className="placeholder">
        <p>一面を読み込めませんでした</p>
        <button
          type="button"
          className="tool"
          onClick={() => void arrangement.refetch()}
        >
          再試行
        </button>
      </div>
    )
  if (!arrangement.data)
    return <p className="placeholder">一面を読み込んでいます</p>
  if (arrangement.data.stories.length === 0) return null
  const live = new Map(session.entries.map(e => [e.id, e]))
  const stories = arrangement.data.stories.map(s => ({
    ...s,
    ...live.get(s.id),
  }))
  const next = () => {
    for (const entry of stories) markPassedRead(entry)
    digestSessions.flip(
      session.view,
      stories.map(s => s.id),
    )
  }
  return (
    <FrontPage
      arrangement={{ ...arrangement.data, stories }}
      active={active}
      view={view}
      headlines={layout.headlines}
      canGoBack={session.page > 0}
      onNext={next}
      onBack={() => digestSessions.back(session.view)}
    />
  )
}

export function Digest({
  view,
  active,
  onOpen,
}: {
  view: View
  active: boolean
  onOpen: (id: EntryId) => void
}) {
  const key = viewPath(view)
  const session = useDigestSession(key)
  const [layout, setLayout] = useDigestLayout()
  const [size, setSize] = useDigestSize()
  const { mutate: setState } = useSetEntryState()
  const start = useMutation({
    mutationFn: (n: number) =>
      api.entries(listScope(view, true), 'newest', null, n),
    onSuccess: (page, n) => digestSessions.start(key, n, page.entries),
    onError: (_error, n) => {
      if (session)
        notifyRetry('ダイジェストを準備できませんでした', () => startSession(n))
    },
  })
  const { mutate: startSession, isIdle } = start

  useEffect(() => {
    if (!session && isIdle) startSession(size)
  }, [session, isIdle, startSession, size])

  if (!session) {
    return start.isError ? (
      <div className="placeholder">
        <p>ダイジェストを準備できませんでした</p>
        <button
          type="button"
          className="tool"
          onClick={() => startSession(size)}
        >
          再試行
        </button>
      </div>
    ) : (
      <p className="placeholder">ダイジェストを準備しています</p>
    )
  }

  const settled = settledIds(session)
  const card = session.entries.find(e => !settled.has(e.id))
  const lastDecision = session.decisions.at(-1)

  const onDecide = (kind: DecisionKind) => {
    const decided = digestSessions.decideNext(key, kind)
    if (decided) setState(decided)
  }
  const undo = () => {
    const last = digestSessions.undo(key)
    if (last && Object.keys(last.prior).length > 0)
      setState({ id: last.id, patch: last.prior })
  }
  const more = () => startSession(size)

  const deckEnded = !card
  const frontEnded = session.entries.every(e => isDone(session, e))
  const ended =
    session.entries.length > 0 && (layout === 'deck' ? deckEnded : frontEnded)

  return (
    <div className="digest">
      <div className="digest-top">
        <Progress session={session} />
        <div className="digest-controls">
          <fieldset className="segmented">
            <legend className="visually-hidden">ダイジェストの表示形式</legend>
            {layoutLabels.map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="digest-layout"
                  checked={layout === value}
                  onChange={() => setLayout(value)}
                />
                {label}
              </label>
            ))}
          </fieldset>
          <fieldset className="segmented">
            <legend className="visually-hidden">ダイジェストの件数</legend>
            {digestSizes.map(n => (
              <label key={n}>
                <input
                  type="radio"
                  name="digest-size"
                  checked={size === n}
                  onChange={() => {
                    setSize(n)
                    startSession(n)
                  }}
                />
                {n}
              </label>
            ))}
          </fieldset>
        </div>
      </div>
      <div className="digest-body">
        {session.entries.length === 0 ? (
          <div className="digest-end">
            <div className="digest-end-card">
              <h2>未読の記事はありません</h2>
              <button type="button" className="tool" onClick={more}>
                もう一度確認する
              </button>
            </div>
          </div>
        ) : ended ? (
          <EndScreen
            session={session}
            active={active}
            onMore={more}
            onUndo={layout === 'deck' && lastDecision ? undo : null}
          />
        ) : layout === 'deck' && card ? (
          <Deck
            entry={card}
            active={active}
            canUndo={lastDecision !== undefined}
            onDecide={onDecide}
            onUndo={undo}
            onOpen={() => onOpen(card.id)}
          />
        ) : (
          <FrontPages session={session} active={active} view={view} />
        )}
      </div>
    </div>
  )
}
