import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'

export function migratedSqlite() {
  const db = new DatabaseSync(':memory:')
  const dir = join(import.meta.dirname, '../migrations')
  for (const file of readdirSync(dir).sort()) {
    db.exec(readFileSync(join(dir, file), 'utf8'))
  }
  return db
}

class Statement {
  constructor(
    private db: DatabaseSync,
    private sql: string,
    private params: SQLInputValue[] = [],
  ) {}
  bind(...params: SQLInputValue[]) {
    return new Statement(this.db, this.sql, params)
  }
  async first() {
    return this.db.prepare(this.sql).get(...this.params) ?? null
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.params) }
  }
  async run() {
    return this.runSync()
  }
  runSync() {
    const r = this.db.prepare(this.sql).run(...this.params)
    return { results: [], meta: { changes: Number(r.changes) } }
  }
}

export function asD1(db: DatabaseSync): D1Database {
  return {
    prepare: (sql: string) => new Statement(db, sql),
    async batch(statements: Statement[]) {
      db.exec('BEGIN')
      try {
        const out = statements.map(s => s.runSync())
        db.exec('COMMIT')
        return out
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  } as unknown as D1Database
}
