import { browserHeaders } from '@feed-reader/shared/browser-headers'
import { readCapped } from '../response.ts'
import { type Icon, iconCandidates } from './model.ts'

const MAX_ICON_BYTES = 100 * 1024
const MAX_PAGE_BYTES = 512 * 1024
const TIMEOUT_MS = 10_000

export async function resolveIcon(
  siteUrl: string,
  userAgent: string,
  fetcher: typeof fetch = fetch,
): Promise<Icon | null> {
  const get = (url: string, accept: string) =>
    fetcher(url, {
      headers: browserHeaders(userAgent, accept),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  let candidates: string[]
  try {
    const page = await get(siteUrl, 'text/html')
    const body = page.ok ? await readCapped(page, MAX_PAGE_BYTES) : null
    const pageUrl = page.url || siteUrl
    candidates = iconCandidates(
      body ? new TextDecoder().decode(body) : '',
      pageUrl,
    )
  } catch {
    candidates = iconCandidates('', siteUrl)
  }
  for (const url of candidates) {
    try {
      const res = await get(url, 'image/*')
      const contentType = res.headers
        .get('Content-Type')
        ?.split(';')[0]
        ?.trim()
        .toLowerCase()
      if (!res.ok || !contentType?.startsWith('image/')) continue
      const bytes = await readCapped(res, MAX_ICON_BYTES)
      if (bytes && bytes.byteLength > 0) return { contentType, bytes }
    } catch {}
  }
  return null
}
