import {
  displayTitle,
  type EntryId,
  type EntrySummary,
} from '@feed-reader/shared/entries'
import { useQuery } from '@tanstack/react-query'
import { useRoute } from '../route/navigation.ts'
import { FeedIcon } from '../ui/FeedIcon.tsx'
import { Link } from '../ui/Link.tsx'
import { similarQuery } from './queries.ts'

function SimilarList({ entries }: { entries: EntrySummary[] }) {
  const route = useRoute()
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

export function SimilarEntries({ entryId }: { entryId: EntryId }) {
  const { data } = useQuery(similarQuery(entryId))
  if (!data || (data.related.length === 0 && data.duplicates.length === 0))
    return null
  return (
    <aside className="related" aria-label="関連記事">
      {data.duplicates.length > 0 && (
        <section>
          <h2 className="related-heading">同じ話題</h2>
          <SimilarList entries={data.duplicates} />
        </section>
      )}
      {data.related.length > 0 && (
        <section>
          <h2 className="related-heading">関連記事</h2>
          <SimilarList entries={data.related} />
        </section>
      )}
    </aside>
  )
}
