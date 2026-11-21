import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { isWide } from '../ui/viewport.ts'
import { paneOf, panes, type Route, routeHref, routeOf } from './model.ts'
import { storedPreferences, storePreferences } from './store.ts'

export type HistoryChange = 'push' | 'replace'

export function parseRoute(url: URL): Route {
  return routeOf(url, storedPreferences())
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

const canSlide =
  typeof ViewTransition === 'function' && 'types' in ViewTransition.prototype

function commit(next: Route, update: () => void) {
  const from = panes.indexOf(paneOf(current.route))
  const to = panes.indexOf(paneOf(next))
  if (from === to || isWide() || !canSlide) return update()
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

export function navigate(
  route: Route,
  { history: change = 'push' }: { history?: HistoryChange } = {},
) {
  const href = routeHref(route)
  const from = snapshot()
  storePreferences(from, route)
  if (href === `${location.pathname}${location.search}`) {
    current = { href: '', route: from }
    return notify()
  }
  const opensSheet = from.entryId === null && route.entryId !== null
  commit(route, () => {
    switch (change) {
      case 'replace':
        history.replaceState(history.state, '', href)
        break
      case 'push':
        history.pushState(opensSheet ? { sheet: true } : null, '', href)
        break
    }
    notify()
  })
}

export function closeEntry(route: Route) {
  if (history.state?.sheet) history.back()
  else
    navigate(
      { ...route, entryId: null, original: false },
      { history: 'replace' },
    )
}

export function useRoute() {
  return useSyncExternalStore(subscribe, snapshot)
}
