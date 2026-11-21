import type { EntryId, EntrySummary } from '@feed-reader/shared/entries'
import type { ArrangedStory } from '@feed-reader/shared/front-page'
import { dot } from '../embeddings/model.ts'

export type Signal = { id: EntryId; weight: number; vec: Float32Array }

export const MIN_SIGNALS = 5
export const SIGNAL_LIMIT = 500
const UNEMBEDDED_PENALTY = 0.8

function minMax(values: number[]) {
  const min = Math.min(...values)
  const max = Math.max(...values)
  return values.map(v => (max === min ? 1 : (v - min) / (max - min)))
}

function recencyScores(candidates: EntrySummary[]) {
  const perFeed = new Map<number, number>()
  for (const c of candidates) {
    perFeed.set(c.feed_id, (perFeed.get(c.feed_id) ?? 0) + 1)
  }
  const freshness = minMax(candidates.map(c => c.sort_at))
  return new Map(
    candidates.map((c, i) => [
      c.id,
      0.6 * (freshness[i] ?? 0) + 0.4 / (perFeed.get(c.feed_id) ?? 1),
    ]),
  )
}

export function scoreStories(
  candidates: EntrySummary[],
  vectors: Map<EntryId, Float32Array>,
  signals: Signal[],
): ArrangedStory[] {
  const recency = recencyScores(candidates)
  const byRecency = (c: EntrySummary, factor = 1): ArrangedStory => ({
    ...c,
    score: (recency.get(c.id) ?? 0) * factor,
    basis: 'recency',
  })
  if (signals.length < MIN_SIGNALS) return candidates.map(c => byRecency(c))

  const embedded = candidates.flatMap(c => {
    const vec = vectors.get(c.id)
    return vec ? [{ id: c.id, vec }] : []
  })
  const similarity = minMax(
    embedded.map(({ vec }) =>
      Math.max(...signals.map(s => s.weight * dot(vec, s.vec))),
    ),
  )
  const scores = new Map(embedded.map(({ id }, i) => [id, similarity[i] ?? 0]))
  return candidates.map(c => {
    const score = scores.get(c.id)
    return score === undefined
      ? byRecency(c, UNEMBEDDED_PENALTY)
      : { ...c, score, basis: 'similar' }
  })
}

export function place(stories: ArrangedStory[], headlines: number) {
  const ranked = [...stories].sort(
    (a, b) => b.score - a.score || b.sort_at - a.sort_at,
  )
  const lead: ArrangedStory[] = []
  const feeds = new Set<number>()
  for (const story of ranked) {
    if (lead.length < headlines && !feeds.has(story.feed_id)) {
      lead.push(story)
      feeds.add(story.feed_id)
    }
  }
  for (const story of ranked) {
    if (lead.length < headlines && !lead.includes(story)) lead.push(story)
  }
  return [...lead, ...ranked.filter(story => !lead.includes(story))]
}
