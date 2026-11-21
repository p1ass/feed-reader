import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  parseTheme,
  storeTheme,
  subscribeStoredTheme,
  type Theme,
} from './store.ts'

const themes = [
  { value: 'system', label: 'システム' },
  { value: 'light', label: 'ライト' },
  { value: 'dark', label: 'ダーク' },
] as const satisfies readonly { value: Theme; label: string }[]

function showTheme(theme: Theme) {
  const root = document.documentElement
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute('content', theme === 'system' ? 'light dark' : theme)
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  )) {
    const scheme = meta.dataset.scheme
    meta.media =
      theme === 'system'
        ? `(prefers-color-scheme: ${scheme})`
        : scheme === theme
          ? 'all'
          : 'not all'
  }
}

export function ThemeSwitch() {
  const [theme, setTheme] = useState(() =>
    parseTheme(document.documentElement.dataset.theme),
  )
  useEffect(
    () =>
      subscribeStoredTheme(next => {
        setTheme(next)
        showTheme(next)
      }),
    [],
  )
  const choose = (next: Theme) => {
    const update = () => {
      flushSync(() => setTheme(next))
      showTheme(next)
      storeTheme(next)
    }
    if (
      !document.startViewTransition ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return update()
    document.startViewTransition(update)
  }
  return (
    <fieldset className="theme-switch">
      <legend>テーマ</legend>
      <div className="segmented">
        {themes.map(t => (
          <label key={t.value}>
            <input
              type="radio"
              name="theme"
              value={t.value}
              checked={theme === t.value}
              onChange={() => choose(t.value)}
            />
            {t.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
