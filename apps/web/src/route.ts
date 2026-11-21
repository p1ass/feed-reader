import { EntryId } from '@feed-reader/shared'
import {
  parseView,
  SortOrder,
  type View,
  viewPath,
} from '@feed-reader/shared/reader'
import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

export const modes = ['list', 'edition'] as const
export type Mode = (typeof modes)[number]

export type Route = {
  view: View | null
  entryId: EntryId | null
  mode: Mode
  unread: boolean
  sort: SortOrder
  original: boolean
  q: string
}

const sortKey = 'feed-reader:sort'
const modeKey = 'feed-reader:mode'
const unreadKey = 'feed-reader:unread'

function isMode(value: unknown): value is Mode {
  return modes.includes(value as Mode)
}

function storedMode(): Mode {
  try {
    const mode = localStorage.getItem(modeKey)
    return isMode(mode) ? mode : 'list'
  } catch {
    return 'list'
  }
}

function storeMode(mode: Mode) {
  try {
    localStorage.setItem(modeKey, mode)
  } catch {}
}

function storedSort(): SortOrder {
  try {
    return SortOrder.safeParse(localStorage.getItem(sortKey)).data ?? 'newest'
  } catch {
    return 'newest'
  }
}

function storeSort(sort: SortOrder) {
  try {
    localStorage.setItem(sortKey, sort)
  } catch {}
}

function storedUnread() {
  try {
    return sessionStorage.getItem(unreadKey) === '1'
  } catch {
    return false
  }
}

function storeUnread(unread: boolean) {
  try {
    sessionStorage.setItem(unreadKey, unread ? '1' : '0')
  } catch {}
}

const panes = ['nav', 'list', 'article'] as const
export type Pane = (typeof panes)[number]

export function tracksUnread(view: View) {
  return view.kind !== 'starred' && view.kind !== 'liked'
}

export function showsList(route: Route, view: View) {
  return route.mode === 'list' || route.q !== '' || !tracksUnread(view)
}

export function paneOf(route: Route): Pane {
  return route.entryId !== null ? 'article' : route.view ? 'list' : 'nav'
}

function modeOf(param: string | null, hasView: boolean): Mode {
  if (isMode(param)) return param
  return hasView ? 'list' : storedMode()
}

const routePattern = /^\/(?:(.+?)(?:\/entries\/(\d+))?)?\/?$/

export function parseRoute(url: URL): Route {
  const m = routePattern.exec(url.pathname)
  const view = m?.[1] ? parseView(m[1]) : null
  return {
    view,
    entryId: view ? (EntryId.safeParse(Number(m?.[2])).data ?? null) : null,
    mode: modeOf(url.searchParams.get('mode'), view !== null),
    unread: url.searchParams.has('unread')
      ? url.searchParams.get('unread') === '1'
      : storedUnread(),
    sort:
      SortOrder.safeParse(url.searchParams.get('sort')).data ?? storedSort(),
    original: url.searchParams.get('original') === '1',
    q: view ? (url.searchParams.get('q') ?? '') : '',
  }
}

export function routeHref(route: Route) {
  const path = route.view
    ? `/${viewPath(route.view)}${route.entryId === null ? '' : `/entries/${route.entryId}`}`
    : '/'
  const params = new URLSearchParams()
  if (route.view && route.mode === 'edition') params.set('mode', 'edition')
  if (route.view && route.q) params.set('q', route.q)
  if (route.unread) params.set('unread', '1')
  if (route.view && route.sort === 'oldest') params.set('sort', 'oldest')
  if (route.original && route.entryId !== null) params.set('original', '1')
  const query = params.toString()
  return query ? `${path}?${query}` : path
}

const listeners = new Set<() => void>()
let current = { href: '', route: parseRoute(new URL(location.href)) }

function snapshot() {
  if (current.href !== location.href) {
    current = { href: location.href, route: parseRoute(new URL(location.href)) }
  }
  return current.route
}

function notify() {
  for (const listener of listeners) listener()
}

const stacked = matchMedia('(width < 760px)')
const canSlide =
  typeof ViewTransition === 'function' && 'types' in ViewTransition.prototype

function commit(next: Route, update: () => void) {
  const from = panes.indexOf(paneOf(current.route))
  const to = panes.indexOf(paneOf(next))
  if (from === to || !stacked.matches || !canSlide) return update()
  document.startViewTransition({
    update: () => flushSync(update),
    types: [to > from ? 'push' : 'pop'],
  })
}

window.addEventListener('popstate', e => {
  if (e.hasUAVisualTransition) return notify()
  commit(parseRoute(new URL(location.href)), notify)
})

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function navigate(route: Route, { replace = false } = {}) {
  const href = routeHref(route)
  const from = snapshot()
  if (route.sort !== from.sort) storeSort(route.sort)
  if (route.mode !== from.mode) storeMode(route.mode)
  if (route.unread !== from.unread) storeUnread(route.unread)
  if (href === `${location.pathname}${location.search}`) {
    current = { href: '', route: from }
    return notify()
  }
  const opensSheet = from.entryId === null && route.entryId !== null
  commit(route, () => {
    if (replace) history.replaceState(history.state, '', href)
    else history.pushState(opensSheet ? { sheet: true } : null, '', href)
    notify()
  })
}

export function closeEntry(route: Route) {
  if (history.state?.sheet) history.back()
  else navigate({ ...route, entryId: null, original: false }, { replace: true })
}

export function useRoute() {
  return useSyncExternalStore(subscribe, snapshot)
}
