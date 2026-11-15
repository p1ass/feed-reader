import { describe, expect, it } from 'vitest'
import { decodeBody } from './fetch-feed.ts'

describe('decodeBody', () => {
  const text =
    '<?xml version="1.0" encoding="Shift_JIS"?><rss><channel><title>日記</title></channel></rss>'

  it('decodes using the XML declaration when the header has no charset', () => {
    const sjis = new Uint8Array([0x93, 0xfa, 0x8b, 0x4c])
    const bytes = new Uint8Array([
      ...new TextEncoder().encode(text.slice(0, text.indexOf('日'))),
      ...sjis,
      ...new TextEncoder().encode('</title></channel></rss>'),
    ])
    expect(decodeBody(bytes, 'application/xml')).toContain(
      '<title>日記</title>',
    )
  })

  it('prefers the Content-Type charset', () => {
    const bytes = new TextEncoder().encode(text)
    expect(decodeBody(bytes, 'text/xml; charset=UTF-8')).toBe(text)
  })
})
