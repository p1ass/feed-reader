import { isTrackingPixel } from '@feed-reader/shared/tracking'
import { htmlToText, resolveHref, tagAttributes } from '../html.ts'

export const PREVIEW_VERSION = 1
const EXCERPT_LENGTH = 160
const MIN_THUMBNAIL_PX = 100
const AVATAR_HOSTS =
  /(^|\.)(gravatar\.com|avatars\.githubusercontent\.com|profile-image\.st-hatena\.com|favicon\.st-hatena\.com)$/

export type Preview = { excerpt: string | null; thumbnail_url: string | null }

export function derivePreview(
  html: string | null,
  base: string | null,
): Preview {
  if (html === null) return { excerpt: null, thumbnail_url: null }
  return { excerpt: excerptOf(html), thumbnail_url: thumbnailOf(html, base) }
}

function excerptOf(html: string) {
  const text = htmlToText(html)
  if (text === '') return null
  const chars = [...text]
  if (chars.length <= EXCERPT_LENGTH) return text
  return `${chars.slice(0, EXCERPT_LENGTH).join('').trimEnd()}…`
}

function isUndersized(value: string | null) {
  return (
    value !== null &&
    /^\d+(px)?$/.test(value.trim()) &&
    Number.parseInt(value, 10) < MIN_THUMBNAIL_PX
  )
}

function thumbnailOf(html: string, base: string | null) {
  for (const attrs of tagAttributes(html, 'img')) {
    const href = attrs.get('src')?.trim()
    const src = href ? resolveHref(href, base ?? undefined) : null
    if (!src) continue
    const size = {
      width: attrs.get('width') ?? null,
      height: attrs.get('height') ?? null,
    }
    if (
      isTrackingPixel(size, src) ||
      isUndersized(size.width) ||
      isUndersized(size.height) ||
      AVATAR_HOSTS.test(src.hostname)
    )
      continue
    return src.href
  }
  return null
}
