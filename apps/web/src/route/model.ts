import { EntryId, SortOrder } from '@feed-reader/shared/entries'
import {
  acceptsUnreadFilter,
  parseView,
  type View,
  viewPath,
} from '@feed-reader/shared/views'
import * as z from 'zod/mini'

export const Mode = z.enum(['list', 'digest'])
export type Mode = z.infer<typeof Mode>

export type Route = {
  view: View | null
  entryId: EntryId | null
  mode: Mode
  unread: boolean
  sort: SortOrder
  original: boolean
  q: string
}

export type RoutePreferences = Pick<Route, 'mode' | 'sort' | 'unread'>

export const panes = ['nav', 'list', 'article'] as const
export type Pane = (typeof panes)[number]

const allView: View = { kind: 'all' }

export function viewOf(route: Route): View {
  return route.view ?? allView
}

export function viewRoute(route: Route, view: View): Route {
  return { ...route, view, entryId: null, original: false, q: '' }
}

export function showsList(route: Route, view: View) {
  return route.mode === 'list' || route.q !== '' || !acceptsUnreadFilter(view)
}

export function paneOf(route: Route): Pane {
  return route.entryId !== null ? 'article' : route.view ? 'list' : 'nav'
}

const routePattern = /^\/(?:(.+?)(?:\/entries\/(\d+))?)?\/?$/

export function routeOf(url: URL, preferences: RoutePreferences): Route {
  const m = routePattern.exec(url.pathname)
  const view = m?.[1] ? parseView(m[1]) : null
  return {
    view,
    entryId: view ? (EntryId.safeParse(Number(m?.[2])).data ?? null) : null,
    mode:
      Mode.safeParse(url.searchParams.get('mode')).data ??
      (view ? 'list' : preferences.mode),
    unread: url.searchParams.has('unread')
      ? url.searchParams.get('unread') === '1'
      : preferences.unread,
    sort:
      SortOrder.safeParse(url.searchParams.get('sort')).data ??
      preferences.sort,
    original: url.searchParams.get('original') === '1',
    q: view ? (url.searchParams.get('q') ?? '') : '',
  }
}

export function routeHref(route: Route) {
  const path = route.view
    ? `/${viewPath(route.view)}${route.entryId === null ? '' : `/entries/${route.entryId}`}`
    : '/'
  const params = new URLSearchParams()
  if (route.view && route.mode === 'digest') params.set('mode', 'digest')
  if (route.view && route.q) params.set('q', route.q)
  if (route.unread) params.set('unread', '1')
  if (route.view && route.sort === 'oldest') params.set('sort', 'oldest')
  if (route.original && route.entryId !== null) params.set('original', '1')
  const query = params.toString()
  return query ? `${path}?${query}` : path
}
