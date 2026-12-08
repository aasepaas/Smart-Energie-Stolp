// Light or dark mode. Without a choice the page follows the system setting (CSS media
// query); a choice is stored in this browser and set as data-theme on <html>, which the
// CSS tokens in app.css use. localStorage can be unavailable, so access is wrapped.

export type Theme = 'light' | 'dark'

const KEY = 'ses-theme'

export function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

export function systemTheme(): Theme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** The theme in use: the stored choice, otherwise the system setting. */
export function currentTheme(stored: Theme | null = storedTheme(), system: Theme = systemTheme()): Theme {
  return stored ?? system
}

export function applyTheme(theme: Theme | null): void {
  if (theme) document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
}

export function chooseTheme(theme: Theme): void {
  applyTheme(theme)
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // not available: the choice lasts until the next reload
  }
}
