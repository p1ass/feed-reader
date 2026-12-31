import type { ChatMessage, Sarashina } from './sarashina.ts'

const MAX_SOURCE_CHARS = { sarashina: 12_000, runner: 1800 }
const MIN_SUMMARY_CHARS = 20
const MAX_SUMMARY_CHARS = 120

const SYSTEM_PROMPT =
  'あなたはニュースの編集者です。記事を読むかどうかを読者が判断できる要約を書きます。'

function userPrompt(title: string, source: string) {
  return `次の記事の要点を、日本語の1文で60字から90字で書いてください。\n条件:\n- 記事が伝える具体的な内容や結論を書く\n- 挨拶、自己紹介、連載の案内、「この記事は」「本記事では」は書かない\n- 本文にない事実を加えない\n- 要約の文だけを出力する\n\nタイトル: ${title}\n本文: ${source}`
}

function messages(
  title: string,
  text: string,
  maxSourceChars: number,
): ChatMessage[] {
  const source = [...text].slice(0, maxSourceChars).join('')
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: userPrompt(title, source) },
  ]
}

function acceptedSummary(content: string) {
  const summary = content.replace(/<think>[\s\S]*?<\/think>/g, '').trim()
  const chars = [...summary].length
  if (chars < MIN_SUMMARY_CHARS || chars > MAX_SUMMARY_CHARS) return null
  if (/[\r\n]/.test(summary)) return null
  if (
    !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(summary)
  ) {
    return null
  }
  return summary
}

export type Summarize = (title: string, text: string) => Promise<string | null>

export function createSarashinaSummarizer(
  sarashina: Pick<Sarashina, 'chat'>,
): Summarize {
  return async (title, text) => {
    const outcome = await sarashina.chat(
      messages(title, text, MAX_SOURCE_CHARS.sarashina),
    )
    if (!outcome || outcome.finishReason === 'length') return null
    return acceptedSummary(outcome.content)
  }
}

export function summarizeInOrder(summarizers: Summarize[]): Summarize {
  return async (title, text) => {
    for (const summarize of summarizers) {
      const summary = await summarize(title, text)
      if (summary !== null) return summary
    }
    return null
  }
}

export function createSummarizer(baseUrl: string): Summarize {
  return async function summarize(title, text) {
    const res = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: messages(title, text, MAX_SOURCE_CHARS.runner),
        temperature: 0.2,
        max_tokens: 200,
        cache_prompt: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: AbortSignal.timeout(300_000),
    })
    if (!res.ok) {
      throw new Error(`llama-server ${res.status}: ${await res.text()}`)
    }
    const body = (await res.json()) as {
      choices: { message: { content: string | null }; finish_reason: string }[]
    }
    const choice = body.choices[0]
    if (!choice || choice.finish_reason === 'length') return null
    return acceptedSummary(choice.message.content ?? '')
  }
}
