import { resolveHref, tagAttributes } from '../html.ts'

export type Icon = { contentType: string; bytes: Uint8Array<ArrayBuffer> }

const DAY_MS = 24 * 60 * 60 * 1000
const RETRY_FAILED_MS = 7 * DAY_MS
const REFRESH_MS = 30 * DAY_MS

export function iconCandidates(html: string, pageUrl: string): string[] {
  const icons: string[] = []
  const touch: string[] = []
  for (const attrs of tagAttributes(html, 'link')) {
    const rel = attrs.get('rel')?.toLowerCase().split(/\s+/) ?? []
    const href = attrs.get('href')
    if (!href) continue
    if (rel.includes('icon')) icons.push(href)
    else if (rel.includes('apple-touch-icon')) touch.push(href)
  }
  const urls = [...icons, ...touch, '/favicon.ico'].flatMap(href => {
    const url = resolveHref(href, pageUrl)
    return url ? [url.href] : []
  })
  return [...new Set(urls)]
}

export function isStale(
  stored: { fetched_at: number; failed: number },
  now: number,
): boolean {
  return (
    now - stored.fetched_at > (stored.failed ? RETRY_FAILED_MS : REFRESH_MS)
  )
}
