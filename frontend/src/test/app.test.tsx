import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { features, plans } from '../content'
import { renderAt } from './render'

describe('landing page', () => {
  it('renders hero, nav and every plan', () => {
    renderAt()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Your all-in-oneAI workspace')
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    for (const p of plans) expect(screen.getByTestId(`plan-${p.name}`)).toBeInTheDocument()
  })

  it('theme toggle switches between light and dark', async () => {
    renderAt()
    const before = document.documentElement.dataset.theme
    await userEvent.click(screen.getByRole('button', { name: /switch to (dark|light) theme/i }))
    expect(document.documentElement.dataset.theme).not.toBe(before)
  })

  it('every feature card links to its detail page', async () => {
    for (const f of features) {
      const { unmount } = renderAt()
      await userEvent.click(screen.getByTestId(`feature-${f.slug}`))
      expect(screen.getByRole('heading', { level: 1, name: f.title })).toBeInTheDocument()
      expect(screen.getByText('What you get')).toBeInTheDocument()
      unmount()
    }
  })

  it('mobile menu button opens the menu', async () => {
    renderAt()
    await userEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(screen.getByRole('navigation', { name: 'Mobile' })).toBeInTheDocument()
  })
})

describe('feature page', () => {
  it('Back and See pricing return to the landing page', async () => {
    const first = renderAt('/features/voice')
    await userEvent.click(screen.getByRole('link', { name: 'See pricing' }))
    expect(screen.getByTestId('plan-Pro')).toBeInTheDocument()
    first.unmount()

    renderAt('/features/agents')
    await userEvent.click(screen.getByRole('button', { name: /back to features/i }))
    expect(screen.getAllByTestId(/^feature-/).length).toBeGreaterThan(0)
  })

  it('links to the other features', async () => {
    renderAt('/features/chat')
    await userEvent.click(screen.getByRole('link', { name: /Security first/ }))
    expect(screen.getByRole('heading', { level: 1, name: 'Security first' })).toBeInTheDocument()
  })

  it('unknown feature and unknown route show 404 with a way home', async () => {
    renderAt('/features/nope')
    expect(screen.getByText('404')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Back to home' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('AI workspace')
  })
})
