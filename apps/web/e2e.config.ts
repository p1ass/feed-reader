import { claudeCode } from '@e2e-dev/acp'
import { web } from '@e2e-dev/web'
import { defineConfig } from 'e2e'
import { worker } from './tests/services/worker.ts'

export default defineConfig({
  services: { worker },
  workers: 1,
  targets: [
    {
      engine: web(),
      app: {
        url: 'http://127.0.0.1:0',
        command: {
          executable: 'pnpm',
          args: [
            'exec',
            'vite',
            '--host',
            '127.0.0.1',
            '--port',
            '{port}',
            '--strictPort',
          ],
          env: ({ services }) => ({ API_ORIGIN: services.worker.url }),
          log: '.e2e/logs/app.log',
        },
      },
    },
  ],
  agents: { default: { executor: claudeCode({ model: 'sonnet' }) } },
})
