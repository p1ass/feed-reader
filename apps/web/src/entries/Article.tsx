import {
  displayedBody,
  displayTitle,
  type EntryDetail,
  type EntryId,
  hasTranslation,
  type Rendition,
} from '@feed-reader/shared/entries'
import { useQuery } from '@tanstack/react-query'
import { type MouseEvent, useEffect, useRef } from 'react'
import {
  trackClick,
  trackOpen,
  useDwell,
  useSetEntryState,
} from '../entry-states/queries.ts'
import { useRoute } from '../route/navigation.ts'
import { SimilarEntries } from '../search/SimilarEntries.tsx'
import { FeedIcon } from '../ui/FeedIcon.tsx'
import { useKeys } from '../ui/keys.ts'
import { Link } from '../ui/Link.tsx'
import { fullTime } from '../ui/time.ts'
import { entryQuery } from './queries.ts'
import { ShareButton } from './Share.tsx'
import { sanitizeHtml } from './sanitize.ts'

function Body({
  entry,
  rendition,
}: {
  entry: EntryDetail
  rendition: Rendition
}) {
  const ref = useRef<HTMLDivElement>(null)
  const html = displayedBody(entry, rendition) ?? ''
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let current = true
    sanitizeHtml(html, entry.url ?? entry.site_url).then(
      nodes => current && el.replaceChildren(...nodes),
      () => {
        if (current) el.textContent = '本文を表示できませんでした'
      },
    )
    return () => {
      current = false
    }
  }, [html, entry.url, entry.site_url])
  const onClick = (e: MouseEvent) => {
    if ((e.target as Element).closest('a[href]')) trackClick(entry.id)
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: delegated click tracking on sanitized links
    // biome-ignore lint/a11y/useKeyWithClickEvents: links inside remain keyboard-activatable
    <div
      className="article-body"
      ref={ref}
      onClick={onClick}
      onAuxClick={onClick}
    />
  )
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

function usePop(on: boolean | undefined) {
  const ref = useRef<HTMLSpanElement>(null)
  const previous = useRef(on)
  useEffect(() => {
    if (previous.current === false && on && !reducedMotion.matches) {
      ref.current?.animate([{ scale: 0.55 }, { scale: 1 }], {
        duration: 420,
        easing: 'linear(0, 0.45 15%, 1.08 35%, 0.97 55%, 1.01 75%, 1)',
      })
    }
    previous.current = on
  }, [on])
  return ref
}

function SaveButton({ entry }: { entry: EntryDetail }) {
  const { mutate: setState } = useSetEntryState()
  const glyph = usePop(entry.starred)
  return (
    <button
      type="button"
      className="tool star"
      aria-pressed={entry.starred}
      onClick={() =>
        setState({ id: entry.id, patch: { starred: !entry.starred } })
      }
      title="あとで読むために保存する (s)"
    >
      <span className="star-glyph" ref={glyph} aria-hidden="true">
        {entry.starred ? '★' : '☆'}
      </span>
      {entry.starred ? '保存済み' : '保存'}
    </button>
  )
}

function LikeButton({ entry }: { entry: EntryDetail }) {
  const { mutate: setState } = useSetEntryState()
  const glyph = usePop(entry.liked)
  return (
    <button
      type="button"
      className="tool like"
      aria-pressed={entry.liked}
      onClick={() => setState({ id: entry.id, patch: { liked: !entry.liked } })}
      title="良かった記事にいいねする (l)"
    >
      <span className="star-glyph" ref={glyph} aria-hidden="true">
        {entry.liked ? '♥' : '♡'}
      </span>
      いいね
    </button>
  )
}

function OriginalLink({ entry, url }: { entry: EntryDetail; url: string }) {
  return (
    <a
      className="tool"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackClick(entry.id)}
      title="元記事を開く (v)"
    >
      元記事 ↗
    </a>
  )
}

export function Article({ entryId }: { entryId: EntryId }) {
  const route = useRoute()
  const { data: entry, status, refetch } = useQuery(entryQuery(entryId))
  const { mutate: setState } = useSetEntryState()
  const opened = useRef<EntryId | null>(null)
  useDwell(entryId)

  useKeys({
    s: () =>
      entry && setState({ id: entry.id, patch: { starred: !entry.starred } }),
    l: () =>
      entry && setState({ id: entry.id, patch: { liked: !entry.liked } }),
    m: () => entry && setState({ id: entry.id, patch: { read: !entry.read } }),
    v: () => {
      if (!entry?.url) return
      trackClick(entry.id)
      window.open(entry.url, '_blank', 'noopener,noreferrer')
    },
  })

  useEffect(() => {
    if (!entry || entry.id !== entryId || opened.current === entryId) return
    opened.current = entryId
    trackOpen(entryId)
    if (!entry.read) setState({ id: entryId, patch: { read: true } })
  }, [entry, entryId, setState])

  if (status === 'pending') return <p className="placeholder">読み込み中</p>
  if (!entry)
    return (
      <div className="placeholder">
        <p>記事を読み込めませんでした</p>
        <button type="button" className="tool" onClick={() => void refetch()}>
          再試行
        </button>
      </div>
    )

  const translated = hasTranslation(entry)
  const rendition: Rendition =
    translated && !route.original ? 'translated' : 'original'
  return (
    <article
      className="article"
      lang={rendition === 'translated' ? 'ja' : undefined}
    >
      <header className="article-header">
        <p className="article-feed">
          <FeedIcon feedId={entry.feed_id} title={entry.feed_title} />
          {entry.feed_title}
          {entry.author && ` / ${entry.author}`}
          {' / '}
          <time dateTime={new Date(entry.sort_at).toISOString()}>
            {fullTime(entry.sort_at)}
          </time>
        </p>
        <h1 className="article-title">
          {entry.url ? (
            <a
              href={entry.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackClick(entry.id)}
              onAuxClick={() => trackClick(entry.id)}
            >
              {displayTitle(entry, rendition) || '(無題)'}
            </a>
          ) : (
            displayTitle(entry, rendition) || '(無題)'
          )}
        </h1>
        <section className="toolbar" aria-label="記事の操作">
          <SaveButton entry={entry} />
          <LikeButton entry={entry} />
          <button
            type="button"
            className="tool"
            onClick={() =>
              setState({ id: entry.id, patch: { read: !entry.read } })
            }
            title="既読と未読を切り替える (m)"
          >
            {entry.read ? '未読にする' : '既読にする'}
          </button>
          {translated && (
            <Link
              to={{ ...route, original: !route.original }}
              history="replace"
              className="tool"
              aria-current={route.original ? 'true' : undefined}
            >
              {route.original ? '翻訳を表示' : '原文を表示'}
            </Link>
          )}
          {entry.url && <OriginalLink entry={entry} url={entry.url} />}
          {entry.url && (
            <ShareButton
              title={displayTitle(entry, 'translated') || entry.url}
              url={entry.url}
            />
          )}
        </section>
      </header>
      <Body entry={entry} rendition={rendition} />
      <section className="article-end" aria-label="読み終えた記事の操作">
        <SaveButton entry={entry} />
        <LikeButton entry={entry} />
        {entry.url && <OriginalLink entry={entry} url={entry.url} />}
        {entry.url && (
          <ShareButton
            title={displayTitle(entry, 'translated') || entry.url}
            url={entry.url}
          />
        )}
      </section>
      <SimilarEntries entryId={entry.id} />
    </article>
  )
}
