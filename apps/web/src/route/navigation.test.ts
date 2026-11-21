import type { EntryId } from '@feed-reader/shared/entries'
import type { FeedId, FolderId } from '@feed-reader/shared/subscriptions'
import { describe, expect, it } from 'vitest'
import { type Route, routeHref } from './model.ts'
import { navigate, parseRoute } from './navigation.ts'

const origin = 'https://reader.example'

describe('URLと画面の対応', () => {
  it.each<[string, Route]>([
    [
      '/',
      {
        view: null,
        entryId: null,
        mode: 'list',
        unread: false,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
    [
      '/starred',
      {
        view: { kind: 'starred' },
        entryId: null,
        mode: 'list',
        unread: false,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
    [
      '/folder/5?unread=1',
      {
        view: { kind: 'folder', id: 5 as FolderId },
        entryId: null,
        mode: 'list',
        unread: true,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
    [
      '/feed/3/entries/42?q=rust&unread=1&sort=oldest&original=1',
      {
        view: { kind: 'feed', id: 3 as FeedId },
        entryId: 42 as EntryId,
        mode: 'list',
        unread: true,
        sort: 'oldest',
        original: true,
        q: 'rust',
      },
    ],
  ])('%s を開くと共有した元と同じ画面になる', (href, route) => {
    expect(parseRoute(new URL(href, origin))).toEqual(route)
    expect(routeHref(route)).toBe(href)
  })

  it.each<[string, Route]>([
    [
      '/unknown',
      {
        view: null,
        entryId: null,
        mode: 'list',
        unread: false,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
    [
      '/feed/abc/entries/1',
      {
        view: null,
        entryId: null,
        mode: 'list',
        unread: false,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
    [
      '/feed/99999999999999999999',
      {
        view: null,
        entryId: null,
        mode: 'list',
        unread: false,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
    [
      '/all/entries/99999999999999999999',
      {
        view: { kind: 'all' },
        entryId: null,
        mode: 'list',
        unread: false,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
    [
      '/all?sort=sideways',
      {
        view: { kind: 'all' },
        entryId: null,
        mode: 'list',
        unread: false,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
  ])('壊れたリンク %s は存在する画面にフォールバックする', (href, route) => {
    expect(parseRoute(new URL(href, origin))).toEqual(route)
  })

  it('ダイジェストの URL を開くと同じモードの画面になり、同じ URL に戻せる', () => {
    const route = parseRoute(new URL('/folder/5?mode=digest', origin))

    expect(route.mode).toBe('digest')
    expect(routeHref(route)).toBe('/folder/5?mode=digest')
  })

  it('モードを指定しないビューの URL は、最後にダイジェストを選んでいても一覧で開く', () => {
    localStorage.setItem('feed-reader:mode', 'digest')

    expect(parseRoute(new URL('/all', origin)).mode).toBe('list')
  })

  it('トップの URL は最後に選択したモードで開く', () => {
    navigate({
      view: { kind: 'all' },
      entryId: null,
      mode: 'digest',
      unread: false,
      sort: 'newest',
      original: false,
      q: '',
    })

    expect(parseRoute(new URL('/', origin)).mode).toBe('digest')
  })

  it('選択した並び順を記憶し、並び順を指定しないリンクもその並び順で開く', () => {
    navigate({
      view: { kind: 'all' },
      entryId: null,
      mode: 'list',
      unread: false,
      sort: 'oldest',
      original: false,
      q: '',
    })

    expect(parseRoute(new URL('/starred', origin)).sort).toBe('oldest')
  })

  it('未読のみを有効にすると記憶し、未読の指定がないリンクも未読のみで開く', () => {
    navigate({
      view: { kind: 'all' },
      entryId: null,
      mode: 'list',
      unread: true,
      sort: 'newest',
      original: false,
      q: '',
    })

    expect(parseRoute(new URL('/feed/3', origin)).unread).toBe(true)
  })

  it('未読のみを解除すると、再読み込みしても未読のみに戻らない', () => {
    navigate({
      view: { kind: 'all' },
      entryId: null,
      mode: 'list',
      unread: true,
      sort: 'newest',
      original: false,
      q: '',
    })
    navigate({
      view: { kind: 'all' },
      entryId: null,
      mode: 'list',
      unread: false,
      sort: 'newest',
      original: false,
      q: '',
    })

    expect(location.search).toBe('')
    expect(parseRoute(new URL(location.href)).unread).toBe(false)
  })

  it('未読の指定がない URL で記憶していた未読のみを解除しても、解除を記憶する', () => {
    navigate({
      view: { kind: 'all' },
      entryId: null,
      mode: 'list',
      unread: true,
      sort: 'newest',
      original: false,
      q: '',
    })
    history.replaceState(null, '', '/all')

    navigate({
      view: { kind: 'all' },
      entryId: null,
      mode: 'list',
      unread: false,
      sort: 'newest',
      original: false,
      q: '',
    })

    expect(parseRoute(new URL('/all', origin)).unread).toBe(false)
  })
})
