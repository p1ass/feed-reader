import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

export function migratedSqlite() {
  const db = new DatabaseSync(':memory:')
  const dir = join(import.meta.dirname, '../../migrations')
  for (const file of readdirSync(dir).sort()) {
    db.exec(readFileSync(join(dir, file), 'utf8'))
  }
  return db
}

class Statement {
  private readonly db: DatabaseSync
  private readonly sql: string
  private readonly params: SQLInputValue[]

  constructor(db: DatabaseSync, sql: string, params: SQLInputValue[] = []) {
    this.db = db
    this.sql = sql
    this.params = params
  }

  bind(...params: unknown[]) {
    return new Statement(this.db, this.sql, params as SQLInputValue[])
  }

  async all() {
    const results = this.db.prepare(this.sql).all(...this.params)
    return { results, success: true, meta: {} }
  }

  async first() {
    return (await this.all()).results[0] ?? null
  }

  async run() {
    const { changes } = this.db.prepare(this.sql).run(...this.params)
    return { results: [], success: true, meta: { changes: Number(changes) } }
  }
}

export function d1(db: DatabaseSync) {
  return {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(statements: Statement[]) {
      db.exec('BEGIN')
      try {
        const results = []
        for (const s of statements) results.push(await s.all())
        db.exec('COMMIT')
        return results
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  } as unknown as D1Database
}
