import { readFileSync } from 'node:fs'
import { EntryId } from '@feed-reader/shared/entries'
import type { ArrangedStory } from '@feed-reader/shared/front-page'
import { z } from 'zod'
import { vectorsOf } from '../src/embeddings/service.ts'
import { SORT_AT_SQL } from '../src/entries/model.ts'
import { summariesOf } from '../src/entries/service.ts'
import { MIN_SIGNALS, place, scoreStories } from '../src/front-page/model.ts'
import { signalsExcept } from '../src/front-page/service.ts'
import { d1, migratedSqlite } from '../src/testing/d1.ts'

const NEWER = 6
const OLDER = 5
const HEADLINES = 4

type Positive = { id: EntryId; markedAt: number }
type Replay = {
  candidates: number
  interest: number
  recency: number
  signalFeed: number
}

const PositiveRow = z.object({ id: EntryId, marked_at: z.number() })
const IdRow = z.object({ id: EntryId })

const [dumpPath] = process.argv.slice(2)
if (!dumpPath) {
  console.error('usage: node scripts/front-page-eval.ts <dump.sql>')
  process.exit(1)
}

const sqlite = migratedSqlite()
sqlite.exec('PRAGMA foreign_keys = OFF')
// wrangler の export は文字列の中の NUL をそのまま出力し、node:sqlite の exec はそこで SQL を打ち切る
sqlite.exec(readFileSync(dumpPath, 'utf8').replaceAll('\0', ''))
const db = d1(sqlite)

function positives(): Positive[] {
  const rows = sqlite
    .prepare(
      `SELECT s.entry_id AS id,
        min(coalesce(s.liked_at, s.starred_at), coalesce(s.starred_at, s.liked_at)) AS marked_at
      FROM entry_states s JOIN entry_embeddings x ON x.entry_id = s.entry_id
      WHERE s.liked_at IS NOT NULL OR s.starred_at IS NOT NULL
      ORDER BY marked_at`,
    )
    .all()
  return PositiveRow.array()
    .parse(rows)
    .map(r => ({ id: r.id, markedAt: r.marked_at }))
}

function windowAround(id: EntryId): EntryId[] {
  const rows = sqlite
    .prepare(
      `WITH ordered AS (SELECT e.id, ${SORT_AT_SQL} AS sort_at FROM entries e),
      p AS (SELECT sort_at, id FROM ordered WHERE id = ?1)
      SELECT id FROM (
        SELECT o.id FROM ordered o, p WHERE (o.sort_at, o.id) > (p.sort_at, p.id)
        ORDER BY o.sort_at, o.id LIMIT ?2
      )
      UNION ALL SELECT ?1
      UNION ALL SELECT id FROM (
        SELECT o.id FROM ordered o, p WHERE (o.sort_at, o.id) < (p.sort_at, p.id)
        ORDER BY o.sort_at DESC, o.id DESC LIMIT ?3
      )`,
    )
    .all(id, NEWER, OLDER)
  return IdRow.array()
    .parse(rows)
    .map(r => r.id)
}

async function replay(positive: Positive): Promise<Replay | undefined> {
  const ids = windowAround(positive.id)
  const summaries = await summariesOf(db, ids)
  const candidates = ids.flatMap(id => {
    const summary = summaries.get(id)
    return summary ? [summary] : []
  })
  const [vectors, signals] = await Promise.all([
    vectorsOf(db, ids),
    signalsExcept(db, ids, positive.markedAt),
  ])
  if (signals.length < MIN_SIGNALS) return undefined
  const positionOf = (stories: ArrangedStory[]) =>
    stories.findIndex(s => s.id === positive.id) + 1
  const byRecency = place(scoreStories(candidates, vectors, []), HEADLINES)
  const signalEntries = await summariesOf(
    db,
    signals.map(s => s.id),
  )
  const signalFeeds = new Set([...signalEntries.values()].map(e => e.feed_id))
  const hasSignal = (s: ArrangedStory) => Number(signalFeeds.has(s.feed_id))
  return {
    candidates: candidates.length,
    interest: positionOf(
      place(scoreStories(candidates, vectors, signals), HEADLINES),
    ),
    recency: positionOf(byRecency),
    signalFeed: positionOf(
      [...byRecency].sort((a, b) => hasSignal(b) - hasSignal(a)),
    ),
  }
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

function percent(ratio: number) {
  return `${(ratio * 100).toFixed(1)}%`
}

const all = positives()
const replays: Replay[] = []
for (const positive of all) {
  const result = await replay(positive)
  if (result) replays.push(result)
}

const methods = {
  関心: replays.map(r => r.interest),
  シグナルのあるフィードを優先: replays.map(r => r.signalFeed),
  シグナルなしの採点: replays.map(r => r.recency),
}

console.log(
  `正例 ${all.length} 件 / 再現 ${replays.length} 件 / シグナル不足で除外 ${all.length - replays.length} 件`,
)
if (replays.length === 0) process.exit(0)
for (const [name, positions] of Object.entries(methods)) {
  const inHeadlines = positions.filter(p => p <= HEADLINES).length
  console.log(
    `${name}: 見出しの枠 (上位 ${HEADLINES}) に入った割合 ${percent(inHeadlines / replays.length)}, 順位の中央値 ${median(positions)}`,
  )
}
const randomShare =
  replays.reduce(
    (sum, r) => sum + Math.min(HEADLINES, r.candidates) / r.candidates,
    0,
  ) / replays.length
console.log(
  `無作為の期待値: 見出しの枠に入る割合 ${percent(randomShare)}, 順位の中央値 ${median(replays.map(r => (r.candidates + 1) / 2))}`,
)
