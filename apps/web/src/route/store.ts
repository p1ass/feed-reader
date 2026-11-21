import { SortOrder } from '@feed-reader/shared/entries'
import { Mode, type RoutePreferences } from './model.ts'

const sortKey = 'feed-reader:sort'
const modeKey = 'feed-reader:mode'
const unreadKey = 'feed-reader:unread'

function storedMode(): Mode {
  try {
    return Mode.safeParse(localStorage.getItem(modeKey)).data ?? 'list'
  } catch {
    return 'list'
  }
}

function storedSort(): SortOrder {
  try {
    return SortOrder.safeParse(localStorage.getItem(sortKey)).data ?? 'newest'
  } catch {
    return 'newest'
  }
}

function storedUnread() {
  try {
    return sessionStorage.getItem(unreadKey) === '1'
  } catch {
    return false
  }
}

export function storedPreferences(): RoutePreferences {
  return { mode: storedMode(), sort: storedSort(), unread: storedUnread() }
}

export function storePreferences(from: RoutePreferences, to: RoutePreferences) {
  try {
    if (to.sort !== from.sort) localStorage.setItem(sortKey, to.sort)
  } catch {}
  try {
    if (to.mode !== from.mode) localStorage.setItem(modeKey, to.mode)
  } catch {}
  try {
    if (to.unread !== from.unread)
      sessionStorage.setItem(unreadKey, to.unread ? '1' : '0')
  } catch {}
}
