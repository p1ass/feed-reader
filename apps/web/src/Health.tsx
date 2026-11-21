import type { FeedHealth } from '@feed-reader/shared/reader'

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
