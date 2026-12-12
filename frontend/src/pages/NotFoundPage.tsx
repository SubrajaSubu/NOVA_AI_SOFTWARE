import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <main className="not-found">
      <h1>404</h1>
      <p className="lead">This page does not exist.</p>
      <Link to="/" className="btn btn-primary">
        Back to home
      </Link>
    </main>
  )
}
