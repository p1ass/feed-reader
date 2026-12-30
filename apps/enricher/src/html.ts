import { parseHTML } from 'linkedom'

export function parseFragment(html: string) {
  const { document } = parseHTML(
    `<!doctype html><html><body>${html}</body></html>`,
  )
  return document
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, ch => `&#${ch.codePointAt(0)};`)
}

export function htmlToText(html: string): string {
  const document = parseFragment(html)
  for (const el of Array.from(
    document.body.querySelectorAll('script, style, noscript, template'),
  )) {
    el.remove()
  }
  return (document.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}
