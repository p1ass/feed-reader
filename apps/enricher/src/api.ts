import {
  type CompleteRequest,
  type LeasedEntry,
  LeaseResponse,
} from '@feed-reader/shared/enrich'
import { type FigureId, figurePath } from '@feed-reader/shared/figures'

export type SarashinaApi = 'translate' | 'chat/completions'

export type WorkerApiConfig = {
  baseUrl: string
  token: string
  accessClientId?: string
  accessClientSecret?: string
}

export function createWorkerApi(config: WorkerApiConfig) {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.token}`,
    'Content-Type': 'application/json',
  }
  if (config.accessClientId && config.accessClientSecret) {
    headers['CF-Access-Client-Id'] = config.accessClientId
    headers['CF-Access-Client-Secret'] = config.accessClientSecret
  }

  async function post(path: string, body: unknown): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`${config.baseUrl}/api/enrich${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30_000),
      }).catch((e: unknown) => e as Error)
      if (res instanceof Response && res.ok) return res.json()
      const retryable =
        !(res instanceof Response) || res.status >= 500 || res.status === 409
      if (!retryable || attempt >= 3) {
        const detail =
          res instanceof Response
            ? `${res.status} ${await res.text()}`
            : res.message
        throw new Error(`POST ${path} failed: ${detail}`)
      }
      await new Promise(r => setTimeout(r, attempt * 2000))
    }
  }

  return {
    figureUrl: (id: FigureId) => `${config.baseUrl}${figurePath(id)}`,
    async lease(limit: number): Promise<LeasedEntry[]> {
      return LeaseResponse.parse(await post('/lease', { limit })).entries
    },
    async complete(id: number, result: CompleteRequest) {
      await post(`/${id}/complete`, result)
    },
    async fail(id: number, error: string) {
      await post(`/${id}/fail`, { error: error.slice(0, 2000) })
    },
    sarashina(api: SarashinaApi, body: unknown): Promise<Response | Error> {
      return fetch(`${config.baseUrl}/api/enrich/sarashina/${api}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90_000),
      }).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))))
    },
  }
}

export type WorkerApi = ReturnType<typeof createWorkerApi>
