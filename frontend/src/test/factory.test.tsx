import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { AuthProvider } from '../auth/AuthProvider'
import type { FactoryContext, GateState, ProjectDetail } from '../factory/api'
import { runFactoryCommand } from '../factory/assistant'
import { GatePanel } from '../factory/components'
import { ThemeProvider } from '../theme'
import { renderAt } from './render'

const SHA = 'a'.repeat(64)

const ctx: FactoryContext = {
  user: { id: 'u1', email: 'asha@example.com' },
  orgs: [{ id: 'o1', name: 'Asha', role: 'owner' }],
  system: {
    provider: 'offline', model: 'offline-template', offline: true, error: '', effort: 'high',
    execution_mode: 'disabled', execution_available: false, execution_detail: 'Execution is disabled', worker_mode: 'thread', dev_login: true,
  },
  gates: [], agents: [{ name: 'Business Analyst', role: 'Writes the SRS' }], phases: [], platforms: ['Web'], styles: [], approver_roles: ['owner', 'admin'],
}

const gate: GateState = {
  gate: 'REQUIREMENTS', label: 'Requirements approval', action_gate: false, stages: ['REQUIREMENTS_REVIEW'],
  subject: { kind: 'SRS', version: 2, sha256: SHA }, approved: false, stale: false, last_decision: null,
}

const project = {
  id: 'p1', org_id: 'o1', name: 'HRMS', description: '', platforms: ['Web'], frontend: '', backend: '', database: '', erp: '',
  status: 'REQUIREMENTS_REVIEW', design_preferences: {}, created_at: null, updated_at: null, role: 'owner', job: null,
  can_approve: true, can_edit: true, artifacts: {}, gates: [gate], pending_gates: ['REQUIREMENTS'], actions: [], open_bugs: 0, approvals: [],
} as ProjectDetail

type Call = { url: string; init?: RequestInit }
let calls: Call[]

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

beforeEach(() => {
  calls = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (url.endsWith('/v1/factory/dev-login')) return json({ access_token: 'dev-token', expires_in: 3600 })
      if (url.endsWith('/v1/factory/context')) return json(ctx)
      if (url.endsWith('/v1/factory/projects')) return json([])
      if (url.endsWith('/v1/factory/usage'))
        return json({ totals: { runs: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cost_usd: 0, unpriced_runs: 0 }, by_agent: [], by_model: [], by_project: [] })
      if (url.endsWith('/decisions')) return json({ ok: true })
      if (url.endsWith('/v1/factory/assistant')) {
        const text = JSON.parse(String(init?.body)).text as string
        return /build me an app/i.test(text)
          ? json({ handled: true, reply: 'Created **Clinic Booking** (Web).', navigate: '/app/factory', go: true })
          : json({ handled: false, reply: '', navigate: null, go: false })
      }
      return json({ detail: 'not mocked' }, 404)
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

function renderGate(p: ProjectDetail, path = '/', reload: () => void = () => {}) {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={[path]}>
          <GatePanel project={p} gates={['REQUIREMENTS']} reload={reload} />
        </MemoryRouter>
      </AuthProvider>
    </ThemeProvider>,
  )
}

async function enterWorkspace() {
  renderAt('/signup')
  await userEvent.type(screen.getByLabelText('Full name'), 'Asha Rao')
  await userEvent.type(screen.getByLabelText('Email'), 'asha@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'Sup3r-secret!')
  await userEvent.type(screen.getByLabelText('Confirm password'), 'Sup3r-secret!')
  await userEvent.click(screen.getByRole('button', { name: /create account/i }))
  await userEvent.click(await screen.findByRole('button', { name: /enter workspace/i }))
}

describe('software factory', () => {
  it('is reachable from the sidebar and labels offline mode', async () => {
    await enterWorkspace()
    await userEvent.click(screen.getAllByRole('link', { name: /software factory/i })[0])
    expect(await screen.findByText(/offline template mode/i)).toBeInTheDocument()
    // Demo sign-in: the factory uses the dev token, never anything else.
    const ctxCall = calls.find((c) => c.url.endsWith('/context'))!
    expect((ctxCall.init!.headers as Record<string, string>).Authorization).toBe('Bearer dev-token')
  }, 20000)

  it('approval needs the confirmation and sends the exact artifact hash', async () => {
    const reload = vi.fn()
    renderGate(project, '/', reload)
    await userEvent.click(screen.getByRole('button', { name: /review & decide/i }))
    const dialog = screen.getByRole('dialog', { name: 'Requirements approval' })
    expect(dialog).toHaveTextContent(`sha256 ${SHA}`)
    const approve = within(dialog).getByRole('button', { name: /approve/i })
    expect(approve).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: /reject/i })).toBeDisabled() // comment required
    await userEvent.click(within(dialog).getByRole('checkbox'))
    await userEvent.click(approve)
    await waitFor(() => expect(reload).toHaveBeenCalled())
    const post = calls.find((c) => c.url.endsWith('/projects/p1/decisions'))!
    expect(JSON.parse(post.init!.body as string)).toEqual({ gate: 'REQUIREMENTS', decision: 'APPROVE', artifact_sha256: SHA, comment: '' })
  })

  it('members without the approver role cannot open the decision form', () => {
    renderGate({ ...project, can_approve: false, role: 'member' }, '/?decide=REQUIREMENTS')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /review & decide/i })).not.toBeInTheDocument()
    expect(screen.getByText(/owner or admin approval needed/i)).toBeInTheDocument()
  })

  it('a chat/voice approval link opens the dialog but still needs the confirmation click', () => {
    renderGate(project, '/?decide=REQUIREMENTS')
    const dialog = screen.getByRole('dialog', { name: 'Requirements approval' })
    expect(within(dialog).getByRole('button', { name: /approve/i })).toBeDisabled()
    expect(calls.some((c) => c.url.endsWith('/decisions'))).toBe(false)
  })

  it('ordinary chat messages never reach the factory', async () => {
    for (const text of ['Hello there', 'What time is it?', 'Write me a poem about rain'])
      expect(await runFactoryCommand(text, { getToken: async () => null })).toBeNull()
    expect(calls).toEqual([])
  })

  it('NOVA chat runs factory commands and opens the page', async () => {
    await enterWorkspace()
    await userEvent.click(screen.getAllByRole('link', { name: /^chat$/i })[0])
    await userEvent.type(screen.getByLabelText('Message'), 'Build me an app for clinic booking{Enter}')
    expect(await screen.findByText(/offline template mode/i, {}, { timeout: 8000 })).toBeInTheDocument()
    expect(calls.some((c) => c.url.endsWith('/assistant'))).toBe(true)
  }, 20000)
})
