import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderAt } from './render'

async function signUp(name = 'Asha Rao', email = 'asha@example.com', password = 'Sup3r-secret!') {
  renderAt('/signup')
  await userEvent.type(screen.getByLabelText('Full name'), name)
  await userEvent.type(screen.getByLabelText('Email'), email)
  await userEvent.type(screen.getByLabelText('Password'), password)
  await userEvent.type(screen.getByLabelText('Confirm password'), password)
  await userEvent.click(screen.getByRole('button', { name: /create account/i }))
}

describe('auth', () => {
  it('redirects signed-out visitors from the app to log in', () => {
    renderAt('/app/chat')
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
  })

  it('landing page links to log in and sign up', () => {
    renderAt('/')
    expect(screen.getAllByRole('link', { name: 'Log in' })[0]).toHaveAttribute('href', '/login')
    expect(screen.getByRole('link', { name: /get started free/i })).toHaveAttribute('href', '/signup')
    expect(screen.getByRole('link', { name: 'Choose Pro' })).toHaveAttribute('href', '/signup?plan=Pro')
  })

  it('sign up shows the greeting, then the dashboard', async () => {
    await signUp()
    const dialog = await screen.findByRole('dialog', { name: 'Welcome' })
    expect(dialog).toHaveTextContent('Nova is online')
    await userEvent.click(screen.getByRole('button', { name: /enter workspace/i }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: /Good (morning|afternoon|evening), Asha\./ })).toBeInTheDocument()
  })

  it('sign up validates matching passwords', async () => {
    renderAt('/signup')
    await userEvent.type(screen.getByLabelText('Full name'), 'Asha')
    await userEvent.type(screen.getByLabelText('Email'), 'a@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'longpassword1')
    await userEvent.type(screen.getByLabelText('Confirm password'), 'different123')
    await userEvent.click(screen.getByRole('button', { name: /create account/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('do not match')
  })

  it('log out, then log in with wrong and right passwords', async () => {
    await signUp()
    await userEvent.click(await screen.findByRole('button', { name: /enter workspace/i }))
    await userEvent.click(screen.getByRole('button', { name: /log out/i }))
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText('Email'), 'asha@example.com')
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password')
    await userEvent.click(screen.getByRole('button', { name: /log in/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password')

    await userEvent.clear(screen.getByLabelText('Password'))
    await userEvent.type(screen.getByLabelText('Password'), 'Sup3r-secret!')
    await userEvent.click(screen.getByRole('button', { name: /log in/i }))
    expect(await screen.findByRole('dialog', { name: 'Welcome' })).toBeInTheDocument()
  })
})

describe('workspace', () => {
  async function enter(path: string) {
    await signUp()
    await userEvent.click(await screen.findByRole('button', { name: /enter workspace/i }))
    const link = { '/app/chat': /^chat$/i, '/app/teams': /teams/i, '/app/voice': /voice mode/i, '/app/settings': /settings/i }[path]!
    await userEvent.click(screen.getAllByRole('link', { name: link })[0])
  }

  it('chat sends a message and streams a demo reply into history', async () => {
    await enter('/app/chat')
    await userEvent.type(screen.getByLabelText('Message'), 'What time is it?{Enter}')
    expect(await screen.findByText(/^It's /, {}, { timeout: 4000 })).toBeInTheDocument()
    // The conversation is titled from the first message and listed in the sidebar.
    expect(screen.getByRole('heading', { level: 1, name: 'What time is it?' })).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: /What time is it\?/ }).length).toBeGreaterThan(0)
  })

  it('suggestion cards start a chat', async () => {
    await enter('/app/chat')
    await userEvent.click(screen.getByRole('button', { name: /Learn/ }))
    await waitFor(() => expect(screen.getAllByText(/demo mode/i).length).toBeGreaterThan(0), { timeout: 5000 })
  })

  it('coming-soon pages let you join the waitlist', async () => {
    await enter('/app/teams')
    await userEvent.click(screen.getByRole('button', { name: /notify me/i }))
    expect(screen.getByRole('button', { name: /on the waitlist/i })).toHaveAttribute('aria-pressed', 'true')
  })

  it('voice mode explains when the browser cannot listen', async () => {
    await enter('/app/voice')
    expect(screen.getByText(/Voice input needs Chrome or Edge/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start talking' })).toBeDisabled()
  })

  it('settings can turn off the voice greeting', async () => {
    await enter('/app/settings')
    const sw = screen.getByRole('switch', { name: /voice greeting/i })
    expect(sw).toBeChecked()
    await userEvent.click(sw)
    expect(sw).not.toBeChecked()
  })
})
