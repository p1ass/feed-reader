import { EMBEDDING_DIMS } from '@feed-reader/shared/enrich'
import {
  env,
  type FeatureExtractionPipeline,
  pipeline,
} from '@huggingface/transformers'

const MODEL = 'hotchpotch/bekko-embedding-v1-a8m'
const MAX_TOKENS = 512

export async function createEmbedder(cacheDir?: string) {
  if (cacheDir) env.cacheDir = cacheDir
  const extractor: FeatureExtractionPipeline = await pipeline(
    'feature-extraction',
    MODEL,
    { dtype: 'fp32', device: 'cpu' },
  )
  const tokenizer = extractor.tokenizer
  let queue: Promise<unknown> = Promise.resolve()

  return function embed(text: string): Promise<number[]> {
    const ids = tokenizer.encode(text.slice(0, MAX_TOKENS * 8), {
      add_special_tokens: false,
    })
    const truncated = tokenizer.decode(ids.slice(0, MAX_TOKENS - 2))
    const run = queue.then(async () => {
      const out = await extractor(truncated, {
        pooling: 'mean',
        normalize: true,
      })
      return truncateAndNormalize(Array.from(out.data as Float32Array))
    })
    queue = run.catch(() => {})
    return run
  }
}

export function truncateAndNormalize(v: number[]): number[] {
  const head = v.slice(0, EMBEDDING_DIMS)
  const norm = Math.hypot(...head)
  return head.map(x => x / norm)
}
