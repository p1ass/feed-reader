import { displayTitle } from '@feed-reader/shared/entries'
import type {
  ArrangedStory,
  FrontPageArrangement,
} from '@feed-reader/shared/front-page'
import type { View } from '@feed-reader/shared/views'
import type { CSSProperties } from 'react'
import { type Route, useRoute } from '../route/navigation.ts'
import { FeedIcon } from '../ui/FeedIcon.tsx'
import { useKeys } from '../ui/keys.ts'
import { Link } from '../ui/Link.tsx'
import { clockTime, dayLabel, useNow } from '../ui/time.ts'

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
  story: ArrangedStory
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

export function FrontPage({
  arrangement,
  active,
  view,
  headlines,
  canGoBack,
  onNext,
  onBack,
}: {
  arrangement: FrontPageArrangement
  active: boolean
  view: View
  headlines: number
  canGoBack: boolean
  onNext: () => void
  onBack: () => void
}) {
  const route = useRoute()
  useKeys(
    active
      ? {
          space: onNext,
          arrowright: onNext,
          'shift+space': onBack,
          arrowleft: onBack,
        }
      : {},
  )
  const to = (story: ArrangedStory): Route => ({
    ...route,
    view,
    entryId: story.id,
    original: false,
  })
  const [lead, ...rest] = arrangement.stories
  const second = rest.slice(0, headlines - 1)
  const small = rest.slice(headlines - 1)
  return (
    <div className="front">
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
          ← 前へ <kbd className="deck-kbd">⇧Space</kbd>
        </button>
        <button type="button" className="tool primary" onClick={onNext}>
          次へ <kbd className="deck-kbd">Space</kbd>
        </button>
      </footer>
    </div>
  )
}
