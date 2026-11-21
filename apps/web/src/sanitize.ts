import { isTrackingPixel } from '@feed-reader/shared/tracking'

const blockedElements = [
  'script',
  'style',
  'link',
  'meta',
  'base',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'textarea',
  'select',
]
const foreignElements = [
  { name: 'svg', namespace: 'http://www.w3.org/2000/svg' },
  { name: 'math', namespace: 'http://www.w3.org/1998/Math/MathML' },
]
const blockedAttributes = ['style', 'class', 'id']

type NativeSanitizerConfig = {
  removeElements: (string | { name: string; namespace: string })[]
  removeAttributes: string[]
}
type DocumentWithSanitizer = typeof Document & {
  parseHTML?: (
    html: string,
    options: { sanitizer: NativeSanitizerConfig },
  ) => Document
}

let domPurify: Promise<typeof import('dompurify').default> | undefined

const loadDomPurify = () => {
  domPurify ??= import('dompurify').then(m => m.default)
  return domPurify
}

export function preloadSanitizer() {
  if (!(Document as DocumentWithSanitizer).parseHTML) void loadDomPurify()
}

async function parseSanitized(html: string): Promise<Document> {
  const native = (Document as DocumentWithSanitizer).parseHTML
  if (native) {
    return native(html, {
      sanitizer: {
        removeElements: [...blockedElements, ...foreignElements],
        removeAttributes: blockedAttributes,
      },
    })
  }
  const purify = await loadDomPurify()
  const clean = purify.sanitize(html, {
    FORBID_TAGS: [...blockedElements, ...foreignElements.map(e => e.name)],
    FORBID_ATTR: blockedAttributes,
    ALLOW_DATA_ATTR: false,
  })
  return new DOMParser().parseFromString(clean, 'text/html')
}

function absolute(raw: string, base: string | null) {
  try {
    const url = new URL(raw, base ?? undefined)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch {
    return null
  }
}

function rewrite(doc: Document, base: string | null) {
  for (const a of doc.querySelectorAll('a')) {
    const raw = a.getAttribute('href')
    const href = raw === null ? null : absolute(raw, base)
    if (href) a.setAttribute('href', href.href)
    else a.removeAttribute('href')
    a.setAttribute('target', '_blank')
    a.setAttribute('rel', 'noopener noreferrer')
  }
  for (const img of doc.querySelectorAll('img')) {
    const raw = img.getAttribute('src')
    const src = raw ? absolute(raw, base) : null
    if (
      !src ||
      isTrackingPixel(
        {
          width: img.getAttribute('width'),
          height: img.getAttribute('height'),
        },
        src,
      )
    ) {
      img.remove()
      continue
    }
    img.setAttribute('src', src.href)
    img.removeAttribute('srcset')
    img.setAttribute('loading', 'lazy')
    img.setAttribute('decoding', 'async')
    img.setAttribute('referrerpolicy', 'no-referrer')
    img.addEventListener('error', () => img.remove(), { once: true })
  }
  for (const media of doc.querySelectorAll('source, video, audio')) {
    const src = media.getAttribute('src')
    if (src === null) continue
    const url = absolute(src, base)
    if (url) media.setAttribute('src', url.href)
    else media.removeAttribute('src')
  }
}

export async function sanitizeHtml(html: string, base: string | null) {
  const doc = await parseSanitized(html)
  rewrite(doc, base)
  return [...doc.body.childNodes]
}
