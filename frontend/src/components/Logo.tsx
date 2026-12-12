import { Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'

export function Logo() {
  return (
    <Link to="/" className="logo" aria-label="Nova AI home">
      <span className="logo-mark">
        <Sparkles size={18} />
      </span>
      <span className="logo-text">Nova AI</span>
    </Link>
  )
}
