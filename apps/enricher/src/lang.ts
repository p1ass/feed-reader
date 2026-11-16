import type { EnrichLang } from '@feed-reader/shared/enrich'

const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/gu
const HAN = /\p{Script=Han}/gu
const LATIN = /\p{Script=Latin}/gu
const LETTER = /\p{L}/gu

export function detectLang(text: string): EnrichLang {
  const s = text.replace(/https?:\/\/\S+/g, '').replace(/`[^`]*`/g, '')
  const count = (re: RegExp) => s.match(re)?.length ?? 0
  const letters = count(LETTER)
  if (letters === 0) return 'other'
  const kana = count(KANA)
  const han = count(HAN)
  if (kana >= 2 || (kana >= 1 && kana + han >= 3)) return 'ja'
  if (han / letters > 0.3) return 'other'
  if (count(LATIN) / letters > 0.8) return 'en'
  return 'other'
}

export function addsJapanese(source: string, output: string): boolean {
  const japanese = (text: string) =>
    (text.match(KANA)?.length ?? 0) + (text.match(HAN)?.length ?? 0)
  return japanese(output) > japanese(source)
}
