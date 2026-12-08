// Button to switch between light and dark mode; shown in every top bar.

import { useState } from 'react'
import { texts } from '../texts'
import { chooseTheme, currentTheme, type Theme } from './theme'

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => currentTheme())
  const next: Theme = theme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      className="link-button theme-toggle"
      aria-label={texts.theme.switchTo[next]}
      title={texts.theme.switchTo[next]}
      onClick={() => {
        chooseTheme(next)
        setTheme(next)
      }}
    >
      {texts.theme.label[next]}
    </button>
  )
}
