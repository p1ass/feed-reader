import type { FeedHealth } from '@feed-reader/shared/crawl'
import type { CronState } from '@feed-reader/shared/monitoring'
import type { FolderTree } from '@feed-reader/shared/subscriptions'
import { allFeeds } from '../subscriptions/model.ts'

export type Failing = Extract<FeedHealth, { kind: 'failing' }>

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

export function failingFeeds(tree: FolderTree | undefined) {
  return allFeeds(tree).filter(f => f.health.kind === 'failing')
}

export function attentionLabel(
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
