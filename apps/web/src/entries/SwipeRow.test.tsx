import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { App } from '../App.tsx'

function stubApi(flags: { starred: boolean; liked: boolean }) {
  const statePuts: unknown[] = []
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path === '/api/tree')
      return Response.json({
        folders: [],
        unfiled: [],
        unread: 0,
        starred: 0,
        liked: 0,
      })
    if (path.startsWith('/api/entries?'))
      return Response.json({
        entries: [
          {
            id: 101,
            feed_id: 10,
            feed_title: 'Example Blog',
            url: 'https://blog.example.com/101',
            title: 'スワイプする記事',
            title_ja: null,
            excerpt: null,
            thumbnail_url: null,
            sort_at: 1_767_225_600_000,
            read: false,
            ...flags,
          },
        ],
        next: null,
        as_of: 0,
      })
    if (path === '/api/entries/101/state') {
      const patch = JSON.parse(String(init?.body))
      statePuts.push(patch)
      return Response.json({ read: false, ...flags, ...patch })
    }
    throw new Error(`unexpected request ${path}`)
  })
  return statePuts
}

async function renderList() {
  history.replaceState(null, '', '/all')
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App />
    </QueryClientProvider>,
  )
  return screen.findByText('スワイプする記事')
}

const touch = { pointerId: 1, pointerType: 'touch', isPrimary: true }

describe('一覧の記事のスワイプ', () => {
  it('右へスワイプするといいねが付く', async () => {
    const statePuts = stubApi({ starred: false, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 200 })
    fireEvent.pointerMove(title, { ...touch, clientX: 300 })
    fireEvent.pointerUp(title, { ...touch, clientX: 300 })

    await screen.findByRole('img', { name: 'いいね' })
    await waitFor(() => expect(statePuts).toEqual([{ liked: true }]))
  })

  it('左へスワイプすると保存される', async () => {
    const statePuts = stubApi({ starred: false, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 300 })
    fireEvent.pointerMove(title, { ...touch, clientX: 200 })
    fireEvent.pointerUp(title, { ...touch, clientX: 200 })

    await screen.findByRole('img', { name: '保存済み' })
    await waitFor(() => expect(statePuts).toEqual([{ starred: true }]))
  })

  it('いいね済みの記事を右へスワイプするといいねを取り消す', async () => {
    const statePuts = stubApi({ starred: false, liked: true })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 200 })
    fireEvent.pointerMove(title, { ...touch, clientX: 300 })
    fireEvent.pointerUp(title, { ...touch, clientX: 300 })

    await waitFor(() => expect(statePuts).toEqual([{ liked: false }]))
  })

  it('保存済みの記事を左へスワイプすると保存を取り消す', async () => {
    const statePuts = stubApi({ starred: true, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 300 })
    fireEvent.pointerMove(title, { ...touch, clientX: 200 })
    fireEvent.pointerUp(title, { ...touch, clientX: 200 })

    await waitFor(() => expect(statePuts).toEqual([{ starred: false }]))
  })

  it('確定の距離に届かないまま指を離すと何も変更しない', async () => {
    const statePuts = stubApi({ starred: false, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 200 })
    fireEvent.pointerMove(title, { ...touch, clientX: 289 })
    fireEvent.pointerUp(title, { ...touch, clientX: 289 })
    await act(async () => {})

    expect(statePuts).toEqual([])
  })

  it('確定の距離を超えてから指を戻して離すと何も変更しない', async () => {
    const statePuts = stubApi({ starred: false, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 200 })
    fireEvent.pointerMove(title, { ...touch, clientX: 300 })
    fireEvent.pointerMove(title, { ...touch, clientX: 220 })
    fireEvent.pointerUp(title, { ...touch, clientX: 220 })
    await act(async () => {})

    expect(statePuts).toEqual([])
  })

  it('スワイプの途中でブラウザに操作を奪われると何も変更しない', async () => {
    const statePuts = stubApi({ starred: false, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 200 })
    fireEvent.pointerMove(title, { ...touch, clientX: 300 })
    fireEvent.pointerCancel(title, { ...touch, clientX: 300 })
    await act(async () => {})

    expect(statePuts).toEqual([])
  })

  it('スワイプの直後に届くクリックでは記事を開かない', async () => {
    stubApi({ starred: false, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 200 })
    fireEvent.pointerMove(title, { ...touch, clientX: 240 })
    fireEvent.pointerUp(title, { ...touch, clientX: 240 })
    fireEvent.click(title)

    expect(location.pathname).toBe('/all')
  })

  it('スワイプのあとに記事をタップすると開く', async () => {
    stubApi({ starred: false, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 200 })
    fireEvent.pointerMove(title, { ...touch, clientX: 240 })
    fireEvent.pointerUp(title, { ...touch, clientX: 240 })
    fireEvent.pointerDown(title, { ...touch, clientX: 200 })
    fireEvent.pointerUp(title, { ...touch, clientX: 200 })
    fireEvent.click(title)

    expect(location.pathname).toBe('/all/entries/101')
  })

  it('マウスでドラッグしても何も変更しない', async () => {
    const statePuts = stubApi({ starred: false, liked: false })
    const title = await renderList()
    const mouse = { pointerId: 1, pointerType: 'mouse', isPrimary: true }

    fireEvent.pointerDown(title, { ...mouse, clientX: 200 })
    fireEvent.pointerMove(title, { ...mouse, clientX: 300 })
    fireEvent.pointerUp(title, { ...mouse, clientX: 300 })
    await act(async () => {})

    expect(statePuts).toEqual([])
  })

  it('画面の端から始めた操作では何も変更しない', async () => {
    const statePuts = stubApi({ starred: false, liked: false })
    const title = await renderList()

    fireEvent.pointerDown(title, { ...touch, clientX: 10 })
    fireEvent.pointerMove(title, { ...touch, clientX: 150 })
    fireEvent.pointerUp(title, { ...touch, clientX: 150 })
    await act(async () => {})

    expect(statePuts).toEqual([])
  })
})
