// CLAUDE.md の「日本語の単語の選び方」のうち、語の置き換えで判定できる違反を検出する。pnpm lint は全文書、hook はコミットの差分の追加行を判定する。
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const RULES = [
  {
    pattern: /確かめ(?:る|て|た|ます|られ|ない)/g,
    fix: '「確認する」「確認して」などの熟語にする',
  },
  {
    pattern: /(?<![見書作仕手立言いきしりちみけ])直(?:す|して|した|さ|せ)/g,
    fix: '「修正する」「修正して」などの熟語にする',
  },
  {
    pattern: /(?<![見書作仕手立言いきしりちみけ])直し方/g,
    fix: '「修正方法」にする',
  },
  {
    pattern: /(?<![満不補充発遠])足(?:す|して|した|さ)/g,
    fix: '「追加する」「追加して」などの熟語にする',
  },
  {
    pattern: /させ(?:る|て|た|ない|ず|ます|られ|(?=[、。]))/g,
    fix: '使役を避け、行為者を主語にした文にする（「利用者に使わせる」ではなく「利用者が使う」）',
  },
  {
    pattern: /(?<![出第度正応トレ]|Enterprise |OSS |\d )版(?!権|画)/g,
    fix: 'ソフトウェアのバージョンなら「バージョン」にする',
  },
  { pattern: /(?<![階地断多])層/g, fix: '「レイヤー」にする' },
  { pattern: /資源/g, fix: '「リソース」にする' },
  { pattern: /作業領域/g, fix: '「ワークスペース」にする' },
  { pattern: /正本/g, fix: '「唯一の定義元」などで言い表す' },
  { pattern: /共用体/g, fix: '「ユニオン型」にする' },
]

// 悪い例の引用（「利用者に使わせる」など）とコードは判定しない。
function maskQuotesAndCode(text) {
  const blank = s => s.replace(/[^\n]/g, ' ')
  return text
    .replace(/```[\s\S]*?```/g, blank)
    .replace(/`[^`\n]*`/g, blank)
    .replace(/「[^」\n]*」/g, blank)
}

export function findTermViolations(text) {
  const lines = maskQuotesAndCode(text).split('\n')
  const violations = []
  lines.forEach((line, index) => {
    for (const { pattern, fix } of RULES) {
      for (const match of line.matchAll(pattern)) {
        violations.push({
          line: index + 1,
          word: match[0],
          context: line.trim().slice(0, 120),
          fix,
        })
      }
    }
  })
  return violations
}

export function addedLinesOfDiff(diff) {
  return diff
    .split('\n')
    .filter(line => line.startsWith('+') && !line.startsWith('+++'))
    .map(line => line.slice(1))
    .join('\n')
}

export function formatViolations(violations) {
  return violations
    .map(v => `- 「${v.word}」: ${v.fix}（${v.context}）`)
    .join('\n')
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2)
  const violations = files.flatMap(file =>
    findTermViolations(readFileSync(file, 'utf8')).map(v => ({
      ...v,
      context: `${file}:${v.line} ${v.context}`,
    })),
  )
  if (violations.length > 0) {
    console.error(
      `CLAUDE.md の「日本語の単語の選び方」に反する語が ${violations.length} 件あります。\n${formatViolations(violations)}`,
    )
    process.exit(1)
  }
}
