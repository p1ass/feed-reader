import { EntryId } from '@feed-reader/shared'
import { parseView, type View, viewPath } from '@feed-reader/shared/reader'
import { useSyncExternalStore } from 'react'

export type Route = {
  view: View | null
  entryId: EntryId | null
  unread: boolean
  original: boolean
}

const routePattern = /^\/(?:(.+?)(?:\/entries\/(\d+))?)?\/?$/

export function parseRoute(url: URL): Route {
  const m = routePattern.exec(url.pathname)
  const view = m?.[1] ? parseView(m[1]) : null
  return {
    view,
    entryId: view && m?.[2] ? EntryId.parse(Number(m[2])) : null,
    unread: url.searchParams.get('unread') === '1',
    original: url.searchParams.get('original') === '1',
  }
}

export function routeHref(route: Route) {
  const path = route.view
    ? `/${viewPath(route.view)}${route.entryId === null ? '' : `/entries/${route.entryId}`}`
    : '/'
  const params = new URLSearchParams()
  if (route.unread) params.set('unread', '1')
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

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('popstate', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('popstate', listener)
  }
}

export function navigate(route: Route, { replace = false } = {}) {
  const href = routeHref(route)
  if (href === `${location.pathname}${location.search}`) return
  history[replace ? 'replaceState' : 'pushState'](null, '', href)
  for (const listener of listeners) listener()
}

export function useRoute() {
  return useSyncExternalStore(subscribe, snapshot)
}
