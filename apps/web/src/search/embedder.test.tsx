import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

it('/ で検索欄を開くと、検索語を入力する前に意味検索のモデルを読み込み始める', async () => {
  const posted: unknown[] = []
  vi.stubGlobal(
    'Worker',
    class {
      postMessage(message: unknown) {
        posted.push(message)
      }
      terminate() {}
    },
  )
  vi.stubGlobal('fetch', async (path: string) =>
    path === '/api/tree'
      ? Response.json({
          folders: [],
          unfiled: [],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      : Response.json({ entries: [], next: null, as_of: 0 }),
  )
  history.replaceState(null, '', '/all')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>,
  )

  await userEvent.setup().keyboard('/')

  expect(posted).toEqual([{ type: 'load' }])
})
