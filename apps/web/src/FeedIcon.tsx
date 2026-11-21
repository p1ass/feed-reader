import type { FeedId } from '@feed-reader/shared/subscriptions'
import { useState } from 'react'

export function FeedIcon({ feedId, title }: { feedId: FeedId; title: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span
      className="feed-icon"
      data-failed={failed || undefined}
      aria-hidden="true"
    >
      {failed ? (
        title.trim().charAt(0).toUpperCase()
      ) : (
        <img
          src={`/api/feeds/${feedId}/icon`}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  )
}
