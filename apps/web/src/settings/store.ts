export type Theme = 'system' | 'light' | 'dark'

const themeKey = 'feed-reader:theme'

export function parseTheme(raw: string | null | undefined): Theme {
  return raw === 'light' || raw === 'dark' ? raw : 'system'
}

export function subscribeStoredTheme(listener: (theme: Theme) => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === themeKey) listener(parseTheme(e.newValue))
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

export function storeTheme(theme: Theme) {
  try {
    if (theme === 'system') localStorage.removeItem(themeKey)
    else localStorage.setItem(themeKey, theme)
  } catch {}
}
