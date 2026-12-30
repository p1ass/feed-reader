import { createWorkerApi } from './api.ts'
import { createEmbedder } from './embedding.ts'
import { createPageFetcher } from './fulltext.ts'
import { createPlamo } from './plamo.ts'
import { run } from './run.ts'
import { createSarashina } from './sarashina.ts'
import {
  createSarashinaSummarizer,
  createSummarizer,
  summarizeInOrder,
} from './summary.ts'

const env = process.env
const required = (name: string) => {
  const value = env[name]
  if (!value) throw new Error(`${name} is required`)
  return value
}
const number = (name: string, fallback: number) => {
  const value = Number(env[name] ?? fallback)
  if (!Number.isFinite(value) || value <= 0) throw new Error(`bad ${name}`)
  return value
}

const translateConcurrency = number('TRANSLATE_CONCURRENCY', 1)
const articleConcurrency = number('ARTICLE_CONCURRENCY', 3)
const startedAt = Date.now()
const plamo = createPlamo(
  env.LLAMA_URL ?? 'http://127.0.0.1:8080',
  translateConcurrency,
)
const embedLoad = Date.now()
const embed = await createEmbedder(env.HF_CACHE_DIR)
console.log(
  JSON.stringify({ event: 'embedder-ready', ms: Date.now() - embedLoad }),
)

const api = createWorkerApi({
  baseUrl: required('WORKER_URL').replace(/\/$/, ''),
  token: required('ENRICH_TOKEN'),
  accessClientId: env.CF_ACCESS_CLIENT_ID,
  accessClientSecret: env.CF_ACCESS_CLIENT_SECRET,
})
const sarashina = createSarashina(api.sarashina)

const result = await run(
  {
    api,
    fullText: createPageFetcher(
      env.USER_AGENT ??
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
      api.figureUrl,
    ),
    plamo,
    sarashina,
    summarize: summarizeInOrder([
      createSarashinaSummarizer(sarashina),
      createSummarizer(env.SUMMARY_URL ?? 'http://127.0.0.1:8081'),
    ]),
    embed,
    now: Date.now,
  },
  {
    budgetMs: number('BUDGET_MIN', 40) * 60_000,
    leaseLimit: number('LEASE_LIMIT', articleConcurrency * 2),
    articleConcurrency,
    translateDays: number('TRANSLATE_DAYS', 14),
    summaryDays: number('SUMMARY_DAYS', 7),
    maxEntries: number('MAX_ENTRIES', Number.MAX_SAFE_INTEGER),
  },
  report => console.log(JSON.stringify({ event: 'article', ...report })),
)

console.log(
  JSON.stringify({
    event: 'done',
    ...result,
    ms: Date.now() - startedAt,
    translateConcurrency,
    articleConcurrency,
    plamo: plamo.usage,
    sarashina: sarashina.usage,
  }),
)
