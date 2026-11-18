import type { Edition, EditionStory } from '@feed-reader/shared/edition'
import { displayTitle, type View } from '@feed-reader/shared/reader'
import type { CSSProperties } from 'react'
import { FeedIcon } from './FeedIcon.tsx'
import { useKeys } from './keys.ts'
import { Link } from './Link.tsx'
import type { Route } from './route.ts'
import { clockTime, dayLabel, useNow } from './time.ts'

export type FrontLayout = { size: number; headlines: number }

export const frontLayouts = {
  wide: { size: 12, headlines: 4 },
  narrow: { size: 9, headlines: 3 },
} as const satisfies Record<string, FrontLayout>

const tiers = ['lead', 'second', 'small'] as const
type Tier = (typeof tiers)[number]

function Story({
  story,
  tier,
  to,
}: {
  story: EditionStory
  tier: Tier
  to: Route
}) {
  const now = useNow()
  const title = displayTitle(story) || '(無題)'
  return (
    <article
      className={`story ${tier}`}
      data-read={story.read || undefined}
      style={{ '--score': story.score } as CSSProperties}
    >
      {tier === 'lead' && story.thumbnail_url && (
        <div className="story-pic">
          <img
            src={story.thumbnail_url}
            alt=""
            referrerPolicy="no-referrer"
            decoding="async"
            onError={e => e.currentTarget.parentElement?.remove()}
          />
        </div>
      )}
      <h3 className="story-title">
        <Link to={to} className="story-open">
          {title}
        </Link>
      </h3>
      <p className="story-by">
        <FeedIcon feedId={story.feed_id} title={story.feed_title} />
        <span className="story-feed">{story.feed_title}</span>
        <time dateTime={new Date(story.sort_at).toISOString()}>
          {dayLabel(story.sort_at, now)} {clockTime(story.sort_at)}
        </time>
      </p>
      {tier !== 'small' && story.excerpt && (
        <p className="story-excerpt">{story.excerpt}</p>
      )}
    </article>
  )
}

function basisLabel(edition: Edition) {
  return edition.basis === 'signals'
    ? `見出しの大きさ: いいね・保存・よく読んだ記事 ${edition.signals}件との近さ`
    : '見出しの大きさ: 新しさとフィードの珍しさ'
}

export function FrontPage({
  edition,
  active,
  route,
  view,
  number,
  headlines,
  canGoBack,
  onNext,
  onBack,
}: {
  edition: Edition
  active: boolean
  route: Route
  view: View
  number: number
  headlines: number
  canGoBack: boolean
  onNext: () => void
  onBack: () => void
}) {
  useKeys(
    {
      space: onNext,
      arrowright: onNext,
      'shift+space': onBack,
      arrowleft: onBack,
    },
    active,
  )
  const to = (story: EditionStory): Route => ({
    ...route,
    view,
    entryId: story.id,
    original: false,
  })
  const [lead, ...rest] = edition.stories
  const second = rest.slice(0, headlines - 1)
  const small = rest.slice(headlines - 1)
  return (
    <div className="front">
      <header className="front-mast">
        <span className="front-number">第{number}号</span>
        <span className="front-name">Feed Reader 新聞</span>
        <span className="front-basis">{basisLabel(edition)}</span>
      </header>
      <div className="front-top">
        {lead && <Story story={lead} tier="lead" to={to(lead)} />}
        <div className="front-second">
          {second.map(story => (
            <Story key={story.id} story={story} tier="second" to={to(story)} />
          ))}
        </div>
      </div>
      <div className="front-small">
        {small.map(story => (
          <Story key={story.id} story={story} tier="small" to={to(story)} />
        ))}
      </div>
      <footer className="front-foot">
        <button
          type="button"
          className="tool"
          onClick={onBack}
          disabled={!canGoBack}
        >
          ← 前の号 <kbd className="deck-kbd">⇧Space</kbd>
        </button>
        <span className="front-hint">
          めくると、この号の{edition.stories.length}本を既読にする
        </span>
        <button type="button" className="tool primary" onClick={onNext}>
          次の号 <kbd className="deck-kbd">Space</kbd>
        </button>
      </footer>
    </div>
  )
}
