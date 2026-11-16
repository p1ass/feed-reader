import type { EntryId } from '@feed-reader/shared'
import { displayTitle, type EntrySummary } from '@feed-reader/shared/reader'
import { useQuery } from '@tanstack/react-query'
import { FeedIcon } from './FeedIcon.tsx'
import { Link } from './Link.tsx'
import { similarQuery } from './queries.ts'
import type { Route } from './route.ts'

function RelatedList({
  route,
  entries,
}: {
  route: Route
  entries: EntrySummary[]
}) {
  return (
    <ul className="related-list">
      {entries.map(entry => (
        <li key={entry.id}>
          <Link
            to={{ ...route, entryId: entry.id, original: false }}
            className="related-entry"
          >
            <span className="entry-meta">
              <FeedIcon feedId={entry.feed_id} title={entry.feed_title} />
              <span className="entry-feed">{entry.feed_title}</span>
            </span>
            <span className="related-title">
              {displayTitle(entry) || '(無題)'}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}

export function Related({
  route,
  entryId,
}: {
  route: Route
  entryId: EntryId
}) {
  const { data } = useQuery(similarQuery(entryId))
  if (!data || (data.related.length === 0 && data.duplicates.length === 0))
    return null
  return (
    <aside className="related" aria-label="関連記事">
      {data.duplicates.length > 0 && (
        <section>
          <h2 className="related-heading">同じ話題</h2>
          <RelatedList route={route} entries={data.duplicates} />
        </section>
      )}
      {data.related.length > 0 && (
        <section>
          <h2 className="related-heading">関連記事</h2>
          <RelatedList route={route} entries={data.related} />
        </section>
      )}
    </aside>
  )
}
