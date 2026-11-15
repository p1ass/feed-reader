const STOP = ['<|plamo:tag|>', '<|plamo:bos|>']
const MAX_INPUT_TOKENS = 2000

export function plamoPrompt(source: string, context: string): string {
  return (
    '<|plamo:tag|>dataset<|plamo:msg|>translation' +
    (context ? `<|plamo:tag|>context<|plamo:msg|>${context}` : '') +
    `<|plamo:tag|>input<|plamo:key|>lang<|plamo:val|>en<|plamo:msg|>${source}` +
    '<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>ja<|plamo:key|>form<|plamo:val|>plain<|plamo:msg|>'
  )
}

export type PlamoUsage = { requests: number; predicted: number; ms: number }

export function createPlamo(baseUrl: string, concurrency: number) {
  const acquire = semaphore(concurrency)
  const usage: PlamoUsage = { requests: 0, predicted: 0, ms: 0 }

  async function translate(
    source: string,
    context: string,
    attempt: number,
  ): Promise<string | null> {
    const inputTokens = Math.ceil(source.length / 3)
    if (inputTokens > MAX_INPUT_TOKENS) return null
    const release = await acquire()
    const started = performance.now()
    try {
      const res = await fetch(`${baseUrl}/v1/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: plamoPrompt(source, context),
          temperature: attempt === 0 ? 0 : 0.3,
          max_tokens: Math.max(256, inputTokens * 2),
          stop: STOP,
          cache_prompt: false,
        }),
        signal: AbortSignal.timeout(300_000),
      })
      if (res.status === 400) return null
      if (!res.ok) {
        throw new Error(`llama-server ${res.status}: ${await res.text()}`)
      }
      const body = (await res.json()) as {
        choices: { text: string; finish_reason: string }[]
        timings?: { predicted_n?: number }
      }
      usage.requests++
      usage.predicted += body.timings?.predicted_n ?? 0
      const choice = body.choices[0]
      if (!choice || choice.finish_reason === 'length') return null
      return choice.text.trim()
    } finally {
      usage.ms += performance.now() - started
      release()
    }
  }

  return { translate, usage }
}

export type Plamo = ReturnType<typeof createPlamo>

function semaphore(limit: number) {
  let active = 0
  const waiting: (() => void)[] = []
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
  return async (): Promise<() => void> => {
    if (active < limit) active++
    else await new Promise<void>(r => waiting.push(r))
    return release
  }
}
