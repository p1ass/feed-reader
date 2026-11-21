export const EMBEDDING_DIMS = 256

export function truncateAndNormalize(v: number[]): number[] {
  const head = v.slice(0, EMBEDDING_DIMS)
  const norm = Math.hypot(...head)
  return head.map(x => x / norm)
}
