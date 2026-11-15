export type Icon = { contentType: string; bytes: Uint8Array<ArrayBuffer> }

const MAX_ICON_BYTES = 100 * 1024
const MAX_PAGE_BYTES = 512 * 1024
const TIMEOUT_MS = 10_000

const attributePattern = /([^\s"'=<>/]+)\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+)/g

function attributes(tag: string) {
  const attrs = new Map<string, string>()
  for (const [, name, raw] of tag.matchAll(attributePattern)) {
    if (name && raw)
      attrs.set(name.toLowerCase(), raw.replace(/^["']|["']$/g, ''))
  }
  return attrs
}

export function iconCandidates(html: string, pageUrl: string): string[] {
  const icons: string[] = []
  const touch: string[] = []
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributes(tag)
    const rel = attrs.get('rel')?.toLowerCase().split(/\s+/) ?? []
    const href = attrs.get('href')
    if (!href) continue
    if (rel.includes('icon')) icons.push(href)
    else if (rel.includes('apple-touch-icon')) touch.push(href)
  }
  const urls = [...icons, ...touch, '/favicon.ico'].flatMap(href => {
    try {
      const url = new URL(href, pageUrl)
      return url.protocol === 'http:' || url.protocol === 'https:'
        ? [url.href]
        : []
    } catch {
      return []
    }
  })
  return [...new Set(urls)]
}

async function readCapped(res: Response, cap: number) {
  if (Number(res.headers.get('Content-Length') ?? 0) > cap) return null
  const reader = res.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > cap) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

export async function resolveIcon(
  siteUrl: string,
  userAgent: string,
  fetcher: typeof fetch = fetch,
): Promise<Icon | null> {
  const get = (url: string, accept: string) =>
    fetcher(url, {
      headers: { 'User-Agent': userAgent, Accept: accept },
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
