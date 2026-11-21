import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

describe('フォルダ名の変更', () => {
  it('同じ名前のフォルダがあるときは、エラーを表示して入力した名前を残す', async () => {
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === '/api/tree')
        return Response.json({
          folders: [{ id: 7, name: 'Tech', unread: 0, feeds: [] }],
          unfiled: [],
          unread: 0,
          starred: 0,
          liked: 0,
        })
      if (path === '/api/folders/7' && init?.method === 'PATCH')
        return Response.json({ kind: 'name-taken' }, { status: 409 })
      return Response.json({ entries: [], next: null, as_of: 0 })
    })
    history.replaceState(null, '', '/folder/7')
    render(
      <QueryClientProvider client={new QueryClient()}>
        <App />
      </QueryClientProvider>,
    )
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('menuitem', {
        name: '名前を変更',
        hidden: true,
      }),
    )
    const name = screen.getByRole('textbox', { name: 'フォルダ名' })

    await user.clear(name)
    await user.type(name, 'News')
    await user.click(screen.getByRole('button', { name: '変更' }))

    expect((await screen.findByRole('alert')).textContent).toBe(
      '同じ名前のフォルダがすでにあります。',
    )
    expect(name).toHaveProperty('value', 'News')
  })
})
