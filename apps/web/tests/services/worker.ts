import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { promisify } from 'node:util'
import { defineService } from 'e2e'

const workerDir = join(import.meta.dirname, '../../../worker')
const run = promisify(execFile)

function wrangler(args: string[], signal?: AbortSignal) {
  return run('pnpm', ['exec', 'wrangler', ...args], { cwd: workerDir, signal })
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  server.close()
  if (address === null || typeof address === 'string') {
    throw new Error('空いているポートを取得できない')
  }
  return address.port
}

async function waitUntilListening(
  url: string,
  dev: ChildProcess,
  signal: AbortSignal,
) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (dev.exitCode !== null)
      throw new Error(`wrangler dev が終了した (exit ${dev.exitCode})`)
    // health は cron が未実行だと 503 を返すので、応答が返れば起動済みとみなす
    const responded = await fetch(`${url}/api/health`, { signal }).then(
      () => true,
      () => false,
    )
    if (responded) return
    await setTimeout(500, undefined, { signal })
  }
  throw new Error(`${url} の Worker が起動しない`)
}

export const worker = defineService({
  startupTimeout: 120_000,
  async *start({ signal }) {
    const persistTo = await mkdtemp(join(tmpdir(), 'feed-reader-e2e-'))
    const local = ['--local', '--persist-to', persistTo]
    await wrangler(['d1', 'migrations', 'apply', 'DB', ...local], signal)

    const port = await freePort()
    const url = `http://127.0.0.1:${port}`
    // wrangler は workerd を子プロセスで起動するので、プロセスグループごと停止する
    const dev = spawn(
      'pnpm',
      [
        'exec',
        'wrangler',
        'dev',
        ...local,
        '--ip',
        '127.0.0.1',
        '--port',
        String(port),
        '--var',
        'DEV_SKIP_ACCESS:true',
        '--show-interactive-dev-session=false',
      ],
      { cwd: workerDir, detached: true, stdio: 'ignore' },
    )
    const stop = () => {
      if (dev.pid !== undefined && dev.exitCode === null)
        process.kill(-dev.pid, 'SIGTERM')
    }
    try {
      await waitUntilListening(url, dev, signal)
      yield {
        url,
        execute: async (sql: string) => {
          await wrangler([
            'd1',
            'execute',
            'DB',
            ...local,
            '--command',
            sql,
            '--yes',
          ])
        },
      }
    } finally {
      stop()
      await rm(persistTo, { recursive: true, force: true })
    }
  },
})
