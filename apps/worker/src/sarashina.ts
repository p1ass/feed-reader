const SARASHINA_API = 'https://api.sarashina.ai/v1'

export type SarashinaApi = 'translate' | 'chat/completions'

export async function relayToSarashina(
  apiKey: string,
  api: SarashinaApi,
  body: string,
): Promise<Response> {
  const res = await fetch(`${SARASHINA_API}/${api}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body,
    signal: AbortSignal.timeout(60_000),
  })
  const headers = new Headers({
    'Content-Type': res.headers.get('Content-Type') ?? 'application/json',
  })
  const retryAfter = res.headers.get('Retry-After')
  if (retryAfter) headers.set('Retry-After', retryAfter)
  return new Response(res.body, { status: res.status, headers })
}
