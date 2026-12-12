import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../theme-context'

export function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const dark = theme === 'dark'
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme'
  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label={label} title={label}>
      {dark ? <Sun size={20} /> : <Moon size={20} />}
    </button>
  )
}
