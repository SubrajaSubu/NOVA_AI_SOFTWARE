import { Logo } from './Logo'

const year = new Date().getFullYear()

export function Footer() {
  return (
    <footer className="footer">
      <div className="container footer-inner">
        <Logo />
        <span className="muted small">© {year} Nova AI. All rights reserved.</span>
      </div>
    </footer>
  )
}
