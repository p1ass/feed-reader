import { EMBEDDING_DIMS } from '@feed-reader/shared/enrich'
import {
  env,
  type FeatureExtractionPipeline,
  pipeline,
} from '@huggingface/transformers'
import type { EmbedRequest, EmbedResponse } from './embedder.ts'

const MODEL = 'hotchpotch/bekko-embedding-v1-a8m'
const MAX_TOKENS = 512

env.allowLocalModels = false

const post = (message: EmbedResponse) => self.postMessage(message)

let extractor: Promise<FeatureExtractionPipeline> | undefined

function load() {
  const started = performance.now()
  extractor ??= pipeline('feature-extraction', MODEL, {
    dtype: 'fp32',
    device: 'wasm',
    progress_callback: info => {
      if (info.status === 'progress_total')
        post({ type: 'progress', progress: info.progress })
    },
  }).then(
    loaded => {
      post({ type: 'ready', ms: performance.now() - started })
      return loaded
    },
    (error: unknown) => {
      extractor = undefined
      post({ type: 'error', message: String(error) })
      throw error
    },
  )
  return extractor
}

function truncateAndNormalize(v: number[]): number[] {
  const head = v.slice(0, EMBEDDING_DIMS)
  const norm = Math.hypot(...head)
  return head.map(x => x / norm)
}

async function embed(text: string) {
  const model = await load()
  const ids = model.tokenizer.encode(text.slice(0, MAX_TOKENS * 8), {
    add_special_tokens: false,
  })
  const truncated = model.tokenizer.decode(ids.slice(0, MAX_TOKENS - 2))
  const out = await model(truncated, { pooling: 'mean', normalize: true })
  return truncateAndNormalize(Array.from(out.data as Float32Array))
}

let queue: Promise<unknown> = Promise.resolve()

self.onmessage = (e: MessageEvent<EmbedRequest>) => {
  const request = e.data
  if (request.type === 'load') {
    load().catch(() => {})
    return
  }
  queue = queue.then(async () => {
    const started = performance.now()
    try {
      const vec = await embed(request.text)
      post({
        type: 'vector',
        id: request.id,
        vec,
        ms: performance.now() - started,
      })
    } catch (error) {
      post({ type: 'failed', id: request.id, message: String(error) })
    }
  })
}
