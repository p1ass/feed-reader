import type { ListScope, View } from '@feed-reader/shared/views'

export const DISPLAYED_BODY_SQL =
  'coalesce(e.content_ja_html, e.fulltext_html, e.content_html)'

export const SORT_AT_SQL = 'coalesce(e.published_at, e.created_at)'

export const FEED_BODY_DISPLAYED_SQL =
  'content_ja_html IS NULL AND fulltext_html IS NULL'

export const ENTRY_JOINS = `JOIN feeds f ON f.id = e.feed_id
  LEFT JOIN entry_states s ON s.entry_id = e.id`

export type SqlCondition = { sql: string; params: unknown[] }

export function viewCondition(view: View): SqlCondition {
  switch (view.kind) {
    case 'all':
      return { sql: '1', params: [] }
    case 'starred':
      return { sql: 's.starred_at IS NOT NULL', params: [] }
    case 'liked':
      return { sql: 's.liked_at IS NOT NULL', params: [] }
    case 'folder':
      return { sql: 'f.folder_id = ?', params: [view.id] }
    case 'feed':
      return { sql: 'e.feed_id = ?', params: [view.id] }
  }
}

export function scopeConditions(scope: ListScope): SqlCondition[] {
  const view = viewCondition(scope.view)
  return scope.unreadOnly
    ? [view, { sql: 's.read_at IS NULL', params: [] }]
    : [view]
}

export function allOf(conditions: SqlCondition[]): SqlCondition {
  return {
    sql: conditions.map(c => c.sql).join(' AND '),
    params: conditions.flatMap(c => c.params),
  }
}
