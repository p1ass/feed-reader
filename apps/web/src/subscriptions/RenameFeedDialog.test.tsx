import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

describe('フィード名の変更', () => {
  it('変更した名前をサイドバーに表示し、ダイアログを閉じる', async () => {
    let title = 'www.ubs-sumitrust.com'
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/tree')
        return Response.json({
          folders: [],
          unfiled: [
            {
              id: 5,
              folder_id: null,
              title,
              site_url: null,
              unread: 0,
              health: { kind: 'ok' },
            },
          ],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/feeds/5/title' && init?.method === 'PUT') {
        title = JSON.parse(String(init.body)).title
        return new Response(null, { status: 204 })
      }
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    history.replaceState(null, '', '/feed/5')
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <App />
      </QueryClientProvider>,
    )
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('menuitem', { name: '名前を変更', hidden: true }),
    )
    const name = screen.getByRole('textbox', { name: 'フィード名' })

    await user.clear(name)
    await user.type(name, 'UBS CIO レポート')
    await user.click(screen.getByRole('button', { name: '変更' }))

    expect(
      await screen.findByRole('link', { name: /UBS CIO レポート/ }),
    ).toBeDefined()
    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'フィード名' })).toBeNull(),
    )
  })
})
