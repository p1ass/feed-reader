import { describe, expect, it } from 'vitest'
import { detectLang } from './lang.ts'

describe('言語の判定 detectLang', () => {
  it.each([
    ['Go 1.24 の新機能', 'ja'],
    ['Rust製CLIツール', 'ja'],
    ['生成AI時代のSRE', 'ja'],
    ['How we built Tsukuyomi: a ramen recommender', 'en'],
    ['Ruby on Rails 8.0', 'en'],
    ['10x faster CI with Bazel', 'en'],
    ['我们如何构建可扩展的系统', 'other'],
    ['東京大学 研究報告', 'other'],
    ['2026', 'other'],
  ])('%s は %s と判定する', (text, lang) => {
    expect(detectLang(text)).toBe(lang)
  })

  it('日本語の文を判定するとき URL とインラインコードは数えない', () => {
    expect(
      detectLang(
        '`const x = foo()` を https://example.com/some/long/english/path で試した',
      ),
    ).toBe('ja')
  })
})
