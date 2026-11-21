import { EMBEDDING_DIMS } from '@feed-reader/shared/embeddings'

export const SEM_MIN = 0.35
export const DUPLICATE_MIN = 0.95
export const RRF_K = 60

export type Scored<Id> = { id: Id; score: number }

const nibbles = new Uint8Array(128)
for (let i = 0; i < 16; i++) nibbles['0123456789ABCDEF'.charCodeAt(i)] = i

export function vectorFromHex(hex: string): Float32Array {
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] =
      ((nibbles[hex.charCodeAt(2 * i)] ?? 0) << 4) |
      (nibbles[hex.charCodeAt(2 * i + 1)] ?? 0)
  }
  return new Float32Array(bytes.buffer)
}

export function dot(a: Float32Array, b: Float32Array | readonly number[]) {
  let sum = 0
  for (let i = 0; i < EMBEDDING_DIMS; i++) sum += (a[i] ?? 0) * (b[i] ?? 0)
  return sum
}

export function rankByCosine<Id>(
  query: Float32Array | readonly number[],
  candidates: { id: Id; vec: Float32Array }[],
  min = SEM_MIN,
): Scored<Id>[] {
  return candidates
    .map(c => ({ id: c.id, score: dot(c.vec, query) }))
    .filter(c => c.score >= min)
    .sort((a, b) => b.score - a.score)
}

export function fuseRankings<Id>(rankings: Id[][], k = RRF_K): Id[] {
  const scores = new Map<Id, number>()
  for (const ranking of rankings) {
    ranking.forEach((id, rank) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1))
    })
  }
  return [...scores].sort((a, b) => b[1] - a[1]).map(([id]) => id)
}
