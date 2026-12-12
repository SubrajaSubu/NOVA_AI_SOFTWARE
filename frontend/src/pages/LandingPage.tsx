import { ArrowRight, AudioLines, CheckCircle2, ChevronDown, Zap } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Footer } from '../components/Footer'
import { NavBar } from '../components/NavBar'
import { NovaOrb } from '../components/orb/NovaOrb'
import { SectionHeading } from '../components/SectionHeading'
import { faqs, features, plans } from '../content'

function scrollToId(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

export function LandingPage() {
  const { hash } = useLocation()

  // Links like /#pricing (from the nav or a feature page) scroll to that section.
  useEffect(() => {
    if (hash) scrollToId(hash.slice(1))
    else window.scrollTo(0, 0)
  }, [hash])

  return (
    <>
      <NavBar />
      <main>
        <section className="hero">
          <div className="hero-glow" aria-hidden="true" />
          <div className="container hero-inner">
            <div className="hero-copy">
              <span className="chip">
                <Zap size={16} /> Chat · Documents · Voice · Agents
              </span>
              <h1>
                Your all-in-one
                <br />
                <span className="gradient-text">AI workspace</span>
              </h1>
              <p className="muted lead left">
                Nova AI brings AI chat, document answers, voice and safe automation together for individuals, teams
                and businesses in India and worldwide.
              </p>
              <div className="btn-row">
                <Link to="/signup" className="btn btn-primary btn-glow">
                  Get started free <ArrowRight size={18} />
                </Link>
                <button type="button" className="btn btn-outline" onClick={() => scrollToId('features')}>
                  Explore features
                </button>
              </div>
              <p className="muted small hero-note">Free plan forever · No card needed · Made in India</p>
            </div>
            <div className="hero-visual">
              <NovaOrb className="hero-orb" />
              <div className="hero-bubble">
                <AudioLines size={16} /> “Good evening. How can I help you today?”
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="section">
          <div className="container">
            <SectionHeading
              eyebrow="Features"
              title="Everything you need to work with AI"
              subtitle="Built on one secure platform, so each new feature works with the rest."
            />
            <div className="grid features-grid">
              {features.map((f) => (
                <Link key={f.slug} to={`/features/${f.slug}`} className="card card-link feature-card" data-testid={`feature-${f.slug}`}>
                  <span className="icon-tile">
                    <f.icon size={22} />
                  </span>
                  <h3>
                    {f.title} {f.status === 'soon' && <span className="soon-tag">Soon</span>}
                  </h3>
                  <p className="muted">{f.body}</p>
                  <span className="learn-more">
                    Learn more <ArrowRight size={16} />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="section section-alt">
          <div className="container">
            <SectionHeading
              eyebrow="Pricing"
              title="Simple plans in rupees"
              subtitle="Start free. Upgrade when you need more. Prices exclude applicable taxes."
            />
            <div className="grid plans-grid">
              {plans.map((p) => (
                <div key={p.name} className={`card plan-card${p.highlighted ? ' highlighted' : ''}`} data-testid={`plan-${p.name}`}>
                  <div className="plan-head">
                    <h3>{p.name}</h3>
                    {p.highlighted && <span className="badge">Popular</span>}
                  </div>
                  <p className="muted">{p.blurb}</p>
                  <p className="price">
                    <strong>{p.price}</strong> <span>{p.period}</span>
                  </p>
                  <ul className="check-list">
                    {p.points.map((pt) => (
                      <li key={pt}>
                        <CheckCircle2 size={18} /> {pt}
                      </li>
                    ))}
                  </ul>
                  <Link
                    to={p.name === 'Enterprise' ? '/signup?plan=Enterprise' : `/signup?plan=${p.name}`}
                    className={`btn btn-block ${p.highlighted ? 'btn-primary' : 'btn-outline'}`}
                  >
                    {p.name === 'Enterprise' ? 'Contact sales' : p.name === 'Free' ? 'Start free' : `Choose ${p.name}`}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" className="section">
          <div className="container narrow">
            <SectionHeading eyebrow="FAQ" title="Common questions" />
            {faqs.map((f) => (
              <details key={f.q} className="card faq">
                <summary>
                  {f.q} <ChevronDown size={18} className="chevron" />
                </summary>
                <p className="muted">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <Footer />
    </>
  )
}
