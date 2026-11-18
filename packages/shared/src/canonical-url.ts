export const CANONICAL_URL_VERSION = 1

const trackingParams: readonly { name: RegExp; value?: RegExp }[] = [
  { name: /^utm_/ },
  { name: /^fbclid$/ },
  { name: /^gclid$/ },
  { name: /^source$/, value: /^rss/ },
]

function isTracking(pair: string) {
  const [name = '', value = ''] = pair.split('=', 2)
  return trackingParams.some(
    rule =>
      rule.name.test(name.toLowerCase()) && (rule.value?.test(value) ?? true),
  )
}

export function canonicalUrl(raw: string | null) {
  if (raw === null || !URL.canParse(raw)) return null
  const url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  const query = url.search
    .slice(1)
    .split('&')
    .filter(pair => pair !== '' && !isTracking(pair))
    .join('&')
  const path = url.pathname.replace(/\/+$/, '')
  return `https://${url.host}${path}${query === '' ? '' : `?${query}`}`
}
