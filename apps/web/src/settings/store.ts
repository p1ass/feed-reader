export type Theme = 'system' | 'light' | 'dark'

const themeKey = 'feed-reader:theme'

export function storeTheme(theme: Theme) {
  try {
    if (theme === 'system') localStorage.removeItem(themeKey)
    else localStorage.setItem(themeKey, theme)
  } catch {}
}
