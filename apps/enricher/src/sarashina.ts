import * as z from 'zod/mini'
import type { SarashinaApi } from './api.ts'

export type SarashinaRelay = (
  api: SarashinaApi,
  body: unknown,
) => Promise<Response | Error>

// 翻訳と mini-thinking のレート制限は 1 分あたり 30 回で、バーストを許容しない。
const MIN_INTERVAL_MS = 2_100
const MAX_RATE_LIMITED = 3
const SUMMARY_MODEL = 'sarashina3.2-mini-thinking'

const TranslateResponse = z.object({ translated_text: z.string() })
const ChatResponse = z.object({
  choices: z.array(
    z.object({
      message: z.object({ content: z.nullable(z.string()) }),
      finish_reason: z.string(),
    }),
  ),
})

export type ChatMessage = { role: 'system' | 'user'; content: string }
export type ChatOutcome = { content: string; finishReason: string }

export type SarashinaUsage = {
  requests: number
  rateLimited: number
  unavailable: string | null
}

export function createSarashina(
  relay: SarashinaRelay,
  sleep: (ms: number) => Promise<void> = ms =>
    new Promise(r => setTimeout(r, ms)),
) {
  const usage: SarashinaUsage = {
    requests: 0,
    rateLimited: 0,
    unavailable: null,
  }
  const nextStart: Record<SarashinaApi, number> = {
    translate: 0,
    'chat/completions': 0,
  }

  async function call(api: SarashinaApi, body: unknown): Promise<unknown> {
    for (let limited = 0; ; limited++) {
      if (usage.unavailable) return null
      const now = Date.now()
      const start = Math.max(now, nextStart[api])
      nextStart[api] = start + MIN_INTERVAL_MS
      if (start > now) await sleep(start - now)
      usage.requests++
      const res = await relay(api, body)
      if (res instanceof Error) {
        usage.unavailable = res.message
        return null
      }
      if (res.ok) return res.json()
      if (res.status === 429 && limited < MAX_RATE_LIMITED) {
        usage.rateLimited++
        await sleep(Number(res.headers.get('Retry-After') ?? 10) * 1000)
        continue
      }
      // 入力の不正と再試行の上限はその呼び出しだけを諦める。それ以外は実行が終了するまで呼び出さない。
      if ([400, 413, 429].includes(res.status)) return null
      usage.unavailable = `${res.status} ${(await res.text()).slice(0, 200)}`
      return null
    }
  }

  return {
    usage,
    async translate(source: string): Promise<string | null> {
      const parsed = TranslateResponse.safeParse(
        await call('translate', {
          text: source,
          source_lang: 'en',
          target_lang: 'ja',
          style: 'plain',
        }),
      )
      return parsed.success ? parsed.data.translated_text.trim() : null
    },
    async chat(messages: ChatMessage[]): Promise<ChatOutcome | null> {
      const parsed = ChatResponse.safeParse(
        await call('chat/completions', {
          model: SUMMARY_MODEL,
          messages,
          temperature: 0.2,
          reasoning_effort: 'low',
          max_completion_tokens: 4000,
        }),
      )
      const choice = parsed.success ? parsed.data.choices[0] : undefined
      return choice
        ? {
            content: choice.message.content ?? '',
            finishReason: choice.finish_reason,
          }
        : null
    },
  }
}

export type Sarashina = ReturnType<typeof createSarashina>
