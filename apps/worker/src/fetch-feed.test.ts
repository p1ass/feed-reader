import { describe, expect, it } from 'vitest'
import { decodeBody } from './fetch-feed.ts'

describe('フィード本文の文字コード判定 decodeBody', () => {
  it('Content-Type に charset がなければ XML 宣言の文字コードでデコードする', () => {
    const shiftJis = new Uint8Array([
      ...new TextEncoder().encode(
        '<?xml version="1.0" encoding="Shift_JIS"?><title>',
      ),
      0x93,
      0xfa,
      0x8b,
      0x4c,
      ...new TextEncoder().encode('</title>'),
    ])

    expect(decodeBody(shiftJis, 'application/xml')).toBe(
      '<?xml version="1.0" encoding="Shift_JIS"?><title>日記</title>',
    )
  })

  it('Content-Type の charset を XML 宣言より優先する', () => {
    const utf8 = new TextEncoder().encode(
      '<?xml version="1.0" encoding="Shift_JIS"?><title>日記</title>',
    )

    expect(decodeBody(utf8, 'text/xml; charset=UTF-8')).toBe(
      '<?xml version="1.0" encoding="Shift_JIS"?><title>日記</title>',
    )
  })
})
