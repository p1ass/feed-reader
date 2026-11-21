import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseOpml } from '../src/subscriptions/opml.ts'
import { opmlToSql } from '../src/subscriptions/opml-sql.ts'

const [opmlPath, target] = process.argv.slice(2)
if (!opmlPath || (target !== '--local' && target !== '--remote')) {
  console.error(
    'usage: node scripts/import-opml.ts <file.opml> --local|--remote',
  )
  process.exit(1)
}

const opml = parseOpml(readFileSync(opmlPath, 'utf8'))
const feedCount =
  opml.folders.reduce((n, f) => n + f.feeds.length, 0) + opml.unfiled.length
console.log(`${opml.folders.length} folders, ${feedCount} feeds in ${opmlPath}`)

const sqlPath = join(mkdtempSync(join(tmpdir(), 'opml-')), 'import.sql')
writeFileSync(sqlPath, opmlToSql(opml, Date.now()))
execFileSync(
  'npx',
  ['wrangler', 'd1', 'execute', 'DB', target, '--file', sqlPath, '--yes'],
  { stdio: 'inherit' },
)
