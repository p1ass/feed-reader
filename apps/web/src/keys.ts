import { useEffect, useEffectEvent } from 'react'

export type KeyMap = Partial<Record<string, (e: KeyboardEvent) => void>>

let lastInput: 'key' | 'pointer' = 'pointer'
document.addEventListener('keydown', () => (lastInput = 'key'), true)
document.addEventListener('pointerdown', () => (lastInput = 'pointer'), true)

document.addEventListener(
  'click',
  ({ target }) => {
    if (
      lastInput === 'pointer' &&
      target instanceof HTMLInputElement &&
      (target.type === 'radio' || target.type === 'checkbox')
    )
      // ラベルのクリックでは click の後にフォーカスが入る
      setTimeout(() => target.blur())
  },
  true,
)

const openPopovers = new Set<EventTarget>()
document.addEventListener(
  'toggle',
  e => {
    const { newState, target } = e as ToggleEvent
    if (!target) return
    if (newState === 'open') openPopovers.add(target)
    else openPopovers.delete(target)
  },
  true,
)

export function openedByKeyboard() {
  return lastInput === 'key'
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
  )
}

function activatesNatively(e: KeyboardEvent) {
  return (
    (e.key === 'Enter' || e.key === ' ') &&
    e.target instanceof Element &&
    e.target.closest('a[href], button, summary, label') !== null
  )
}

function keyName(e: KeyboardEvent) {
  const key = e.key === ' ' ? 'space' : e.key
  if (key.length === 1) return key
  return e.shiftKey ? `shift+${key.toLowerCase()}` : key.toLowerCase()
}

export function useKeys(map: KeyMap, active = true) {
  const handle = useEffectEvent((e: KeyboardEvent) => {
    if (!active) return
    const action = map[keyName(e)]
    if (!action) return
    e.preventDefault()
    action(e)
  })
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return
      if (isTyping(e.target) || activatesNatively(e)) return
      if (document.querySelector('dialog[open]') || openPopovers.size > 0)
        return
      handle(e)
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}
