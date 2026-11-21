// PreToolUse（Bash）: コミット、PR、Issue のコメントの前に、文章を CLAUDE.md の規則で判定し、違反があれば操作を止める。
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

const MAX_BLOCKS = 3
const MAX_TEXT_CHARS = 60000
const MODEL = process.env.WRITING_CHECK_MODEL ?? 'opus'
const RULE_SECTIONS = [
  '## 日本語の単語の選び方',
  '## ドキュメント作成時のルール',
  '## Pull Request',
]

// 判定の子プロセスの Bash 呼び出しでこの hook が再び動かないようにする。
if (process.env.CLAUDE_WRITING_CHECK === '1') process.exit(0)

const input = JSON.parse(readFileSync(0, 'utf8'))
const command = input.tool_input?.command ?? ''
const projectDir = process.env.CLAUDE_PROJECT_DIR ?? input.cwd
const { findTermViolations, formatViolations, addedLinesOfDiff } = await import(
  join(projectDir, 'scripts/check-terms.mjs')
)

const kind = classify(command)
if (kind === null) process.exit(0)

const workDir = commandWorkDir(command, input.cwd)
const text = collectText(kind, command, workDir).slice(0, MAX_TEXT_CHARS)
if (text.trim() === '') process.exit(0)

const counterFile = join(
  tmpdir(),
  'claude-writing-check',
  `${input.session_id ?? 'unknown'}-${kind}`,
)

const termViolations = findTermViolations(text)
if (termViolations.length > 0) {
  block(
    `CLAUDE.md の「日本語の単語の選び方」に反する語があります。\n${formatViolations(termViolations)}`,
  )
}

const verdict = judgeWithClaude(text)
if (verdict === null) {
  allow('文章の LLM による判定に失敗したため、判定せずに通しました。')
}
if (verdict.ok) {
  rmSync(counterFile, { force: true })
  process.exit(0)
}
block(
  `CLAUDE.md の文章の規則に反する箇所があります。\n${verdict.violations
    .map(v => `- 「${v.quote}」: ${v.rule}。修正案: ${v.fix}`)
    .join('\n')}`,
)

function classify(cmd) {
  if (/\bgit(?:\s+(?:-[cC]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+commit\b/.test(cmd))
    return 'commit'
  if (/\bgh\s+pr\s+(?:create|edit|comment|review)\b/.test(cmd)) return 'pr'
  if (/\bgh\s+issue\s+(?:create|edit|comment)\b/.test(cmd)) return 'issue'
  if (/\bgh\s+api\b/.test(cmd) && /(?:\bbody=|--input\b|\btitle=)/.test(cmd))
    return 'api'
  return null
}

function commandWorkDir(cmd, cwd) {
  const cd = cmd.match(/^\s*cd\s+("[^"]+"|'[^']+'|\S+)\s*&&/)
  const gitC = cmd.match(/\bgit\s+-C\s+("[^"]+"|'[^']+'|\S+)/)
  const dir = (gitC ?? cd)?.[1]?.replace(/^["']|["']$/g, '')
  return dir ? resolve(cwd, dir) : cwd
}

function collectText(kind, cmd, dir) {
  const parts = messageArguments(cmd).map(
    message => `# コマンドで渡す文章\n${message}`,
  )
  for (const file of referencedFiles(cmd, dir)) {
    parts.push(
      `# コマンドが読み込むファイル ${file}\n${readFileSync(file, 'utf8')}`,
    )
  }
  if (kind === 'commit') {
    const diff = git(dir, ['diff', '--cached', '-U0', '--', '*.md'])
    const added = addedLinesOfDiff(diff)
    if (added.trim() !== '')
      parts.push(`# ステージした Markdown の追加行\n${added}`)
  }
  return parts.join('\n\n')
}

// コマンドの文字列の全体を判定すると、同じ Bash の呼び出しの sed の置換前の語のような、文章ではない部分まで違反として止めてしまう。
function messageArguments(cmd) {
  const quoted = String.raw`("(?:[^"\\]|\\.)*"|'[^']*')`
  const flagValue = new RegExp(
    String.raw`(?:^|\s)(?:-m|--message|-t|--title|-b|--body)(?:=|\s+)` + quoted,
    'g',
  )
  const fieldValue = new RegExp(
    String.raw`(?:^|\s)(?:-f|-F|--field|--raw-field)\s+(?:["']?)(?:body|title)=` +
      String.raw`("(?:[^"\\]|\\.)*"|'[^']*'|[^\s'"]+)`,
    'g',
  )
  const heredoc = /<<-?\s*['"]?(\w+)['"]?[^\n]*\n([\s\S]*?)\n\s*\1\b/g
  const messages = []
  for (const match of cmd.matchAll(heredoc)) messages.push(match[2])
  const withoutHeredocs = cmd.replace(heredoc, '')
  for (const pattern of [flagValue, fieldValue]) {
    for (const match of withoutHeredocs.matchAll(pattern)) {
      const value = match[1]
      if (value.startsWith('@')) continue
      messages.push(
        value
          .replace(/^"([\s\S]*)"$/, '$1')
          .replace(/^'([\s\S]*)'$/, '$1')
          .replace(/\\"/g, '"'),
      )
    }
  }
  return messages.filter(
    message => message.trim() !== '' && !message.startsWith('$(cat'),
  )
}

function referencedFiles(cmd, dir) {
  const patterns = [
    /--body-file[=\s]+("[^"]+"|'[^']+'|\S+)/g,
    /--input[=\s]+("[^"]+"|'[^']+'|\S+)/g,
    /=@("[^"]+"|'[^']+'|\S+)/g,
    /(?:^|\s)-F\s+("[^"]+"|'[^']+'|[^\s=]+)(?=\s|$)/g,
  ]
  const files = new Set()
  for (const pattern of patterns) {
    for (const match of cmd.matchAll(pattern)) {
      const raw = match[1].replace(/^["']|["']$/g, '')
      const path = isAbsolute(raw) ? raw : resolve(dir, raw)
      if (raw !== '-' && existsSync(path)) files.add(path)
    }
  }
  return [...files]
}

function git(dir, args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
    })
  } catch {
    return ''
  }
}

function ruleText() {
  const claudeMd = readFileSync(join(projectDir, 'CLAUDE.md'), 'utf8')
  return RULE_SECTIONS.map(heading => {
    const start = claudeMd.indexOf(heading)
    if (start < 0) return ''
    const next = claudeMd.indexOf('\n## ', start + heading.length)
    return claudeMd.slice(start, next < 0 ? undefined : next).trim()
  }).join('\n\n')
}

function judgeWithClaude(target) {
  const prompt = `あなたは日本語の技術文書のレビュアーです。次の「規則」に照らして、「判定する文章」の日本語の文に明確な違反があるかを判定してください。

判定の方針:
- コード、コマンドの引数、ファイルのパス、識別子、URL、引用した原文は判定しない。日本語の文だけを判定する
- 明確な違反だけを、1 回の判定ですべて漏れなく挙げる。好みの問題や、規則の文言から判断できない指摘は挙げない
- 違反ごとに、該当する文の一部をそのまま quote に、反した規則の要約を rule に、置き換える文を fix に書く
- 違反がなければ ok を true、violations を空の配列にする

# 規則

${ruleText()}

# 判定する文章

${target}`
  const schema = {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      violations: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            quote: { type: 'string' },
            rule: { type: 'string' },
            fix: { type: 'string' },
          },
          required: ['quote', 'rule', 'fix'],
        },
      },
    },
    required: ['ok', 'violations'],
  }
  const sandbox = mkdtempSync(join(tmpdir(), 'claude-writing-check-'))
  try {
    const result = spawnSync(
      'claude',
      [
        '-p',
        '--model',
        MODEL,
        '--tools',
        '',
        '--settings',
        JSON.stringify({ disableAllHooks: true }),
        '--output-format',
        'json',
        '--json-schema',
        JSON.stringify(schema),
      ],
      {
        cwd: sandbox,
        input: prompt,
        encoding: 'utf8',
        timeout: 240000,
        env: { ...process.env, CLAUDE_WRITING_CHECK: '1' },
      },
    )
    if (result.status !== 0) return null
    const output = JSON.parse(result.stdout).structured_output
    return typeof output?.ok === 'boolean' ? output : null
  } catch {
    return null
  } finally {
    rmSync(sandbox, { recursive: true, force: true })
  }
}

function block(reason) {
  mkdirSync(join(tmpdir(), 'claude-writing-check'), { recursive: true })
  const count =
    (existsSync(counterFile) ? Number(readFileSync(counterFile, 'utf8')) : 0) +
    1
  if (count > MAX_BLOCKS) {
    rmSync(counterFile, { force: true })
    allow(
      `文章の規則の違反で ${MAX_BLOCKS} 回止めた後も違反が残ったため、操作を通しました。残った違反を人間に報告してください。\n${reason}`,
    )
  }
  writeFileSync(counterFile, String(count))
  const output = {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: `${reason}\n\n文章を修正してから、同じ操作を再実行してください（文章の判定による差し戻し ${count}/${MAX_BLOCKS} 回目）。誤判定だと判断した場合は、理由を添えて人間に報告してください。`,
    },
  }
  process.stdout.write(JSON.stringify(output))
  process.exit(0)
}

function allow(message) {
  process.stdout.write(JSON.stringify({ systemMessage: message }))
  process.exit(0)
}
