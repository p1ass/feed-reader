import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

let viewportWidth = 1280
const queries = new Set<{ query: string; listeners: Set<() => void> }>()

function matches(query: string) {
  const m = /^\(width (<|>=) (\d+)px\)$/.exec(query)
  if (!m) return false
  const limit = Number(m[2])
  return m[1] === '<' ? viewportWidth < limit : viewportWidth >= limit
}

export function setViewportWidth(width: number) {
  viewportWidth = width
  for (const { listeners } of queries)
    for (const listener of listeners) listener()
}

window.matchMedia = (query: string) => {
  const entry = { query, listeners: new Set<() => void>() }
  queries.add(entry)
  return {
    media: query,
    get matches() {
      return matches(query)
    },
    addEventListener: (_: string, listener: () => void) =>
      entry.listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) =>
      entry.listeners.delete(listener),
  } as unknown as MediaQueryList
}

window.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver
Element.prototype.scrollIntoView = () => {}
HTMLElement.prototype.hidePopover = () => {}
HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
HTMLDialogElement.prototype.close = function () {
  this.open = false
  this.dispatchEvent(new Event('close'))
}
Element.prototype.animate = () =>
  ({ finished: Promise.resolve(), cancel() {} }) as unknown as Animation
navigator.sendBeacon = () => true
window.Worker = class {
  postMessage() {}
  terminate() {}
} as unknown as typeof Worker

beforeEach(() => {
  setViewportWidth(1280)
  localStorage.clear()
  sessionStorage.clear()
  history.replaceState(null, '', '/')
})

afterEach(() => cleanup())
