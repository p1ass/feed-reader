import type { EntryId, FeedId, FolderId } from '@feed-reader/shared'
import { describe, expect, it } from 'vitest'
import { navigate, parseRoute, type Route, routeHref } from './route.ts'

const origin = 'https://reader.example'

describe('route URLs', () => {
  it.each<[string, Route]>([
    [
      '/',
      {
        view: null,
        entryId: null,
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
        unread: true,
        sort: 'oldest',
        original: true,
        q: 'rust',
      },
    ],
  ])('%s opens the same screen it was shared from', (href, route) => {
    expect(parseRoute(new URL(href, origin))).toEqual(route)
    expect(routeHref(route)).toBe(href)
  })

  it.each<[string, Route]>([
    [
      '/unknown',
      {
        view: null,
        entryId: null,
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
        unread: false,
        sort: 'newest',
        original: false,
        q: '',
      },
    ],
  ])('a broken link %s falls back to a screen that exists', (href, route) => {
    expect(parseRoute(new URL(href, origin))).toEqual(route)
  })

  it('remembers the chosen sort order for links that do not specify one', () => {
    navigate({
      view: { kind: 'all' },
      entryId: null,
      unread: false,
      sort: 'oldest',
      original: false,
      q: '',
    })

    expect(parseRoute(new URL('/starred', origin)).sort).toBe('oldest')
  })
})
