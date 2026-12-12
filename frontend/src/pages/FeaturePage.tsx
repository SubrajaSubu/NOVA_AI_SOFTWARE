import { ArrowLeft, CheckCircle2, Clock } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Footer } from '../components/Footer'
import { NavBar } from '../components/NavBar'
import { featureBySlug, features } from '../content'
import { NotFoundPage } from './NotFoundPage'

export function FeaturePage() {
  const { slug } = useParams()
  const navigate = useNavigate()
  const feature = featureBySlug(slug)

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [slug])

  if (!feature) return <NotFoundPage />
  const others = features.filter((f) => f.slug !== feature.slug)

  return (
    <>
      <NavBar />
      <main className="section">
        <div className="container narrow">
          <button type="button" className="btn btn-text back" onClick={() => navigate('/#features')}>
            <ArrowLeft size={18} /> Back to features
          </button>

          <span className="icon-tile large">
            <feature.icon size={32} />
          </span>
          <h1 className="feature-title">{feature.title}</h1>
          <p className="muted lead left">{feature.body}</p>
          {feature.status === 'live' ? (
            <span className="chip live">
              <span className="live-dot" /> Available now
            </span>
          ) : (
            <span className="chip">
              <Clock size={16} /> Coming soon: in development
            </span>
          )}

          <h2 className="sub">What you get</h2>
          <ul className="check-list">
            {feature.details.map((d) => (
              <li key={d}>
                <CheckCircle2 size={20} /> {d}
              </li>
            ))}
          </ul>

          <h2 className="sub">Included in</h2>
          <div className="chip-row">
            {feature.plans.map((p) => (
              <span key={p} className="chip plain">
                {p}
              </span>
            ))}
          </div>

          <div className="btn-row">
            <Link to={feature.appPath} className="btn btn-primary btn-glow">
              {feature.status === 'live' ? 'Try it now' : 'Join the waitlist'}
            </Link>
            <Link to="/#pricing" className="btn btn-outline">
              See pricing
            </Link>
            <Link to="/#features" className="btn btn-outline">
              All features
            </Link>
          </div>

          <hr />
          <h3>Other features</h3>
          <div className="chip-row">
            {others.map((f) => (
              <Link key={f.slug} to={`/features/${f.slug}`} className="chip chip-link">
                <f.icon size={16} /> {f.title}
              </Link>
            ))}
          </div>
        </div>
      </main>
      <Footer />
    </>
  )
}
