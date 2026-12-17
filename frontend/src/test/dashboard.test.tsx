import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActivityChart } from '../app/ActivityChart'
import { HEAD, headGeometry, torsoGeometry } from '../components/bot/botGeometry'
import { blendPose, poseFor, REST } from '../components/bot/poses'
import { briefing, dailyActivity } from '../lib/briefing'
import { mouthLevel, mouthShape, speak } from '../lib/voice'
import { renderAt } from './render'

afterEach(() => vi.unstubAllGlobals())

describe('lip sync', () => {
  it('closes for m/b/p and opens wide for vowels', () => {
    expect(mouthShape('m')).toBe(0)
    expect(mouthShape('a')).toBeGreaterThan(mouthShape('t'))
    expect(mouthShape(' ')).toBeLessThan(0.1)
  })

  it('follows the spoken text and closes when speech ends or is stopped', () => {
    const queue: Record<string, (e?: unknown) => void>[] = []
    vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; rate = 1; constructor(t: string) { this.text = t } })
    vi.stubGlobal('speechSynthesis', { cancel: () => {}, getVoices: () => [], speak: (u: never) => queue.push(u) })
    expect(mouthLevel()).toBe(0)
    const onEnd = vi.fn()
    speak('mama', { onEnd })
    queue[0].onstart()
    queue[0].onboundary({ charIndex: 1 })
    expect(mouthLevel()).toBe(1) // "a"
    queue[0].onend()
    expect(mouthLevel()).toBe(0)
    expect(onEnd).toHaveBeenCalledOnce()

    const stop = speak('aaaa')
    queue[1].onstart()
    expect(mouthLevel()).toBe(1)
    stop()
    expect(mouthLevel()).toBe(0)
  })
})

describe('briefing', () => {
  it('names what is waiting and what is running', () => {
    const t = briefing({ name: 'Asha Rao', waiting: ['HRMS'], running: 2, messagesLeft: 1 })
    expect(t).toMatch(/Asha\. HRMS is waiting for your approval\. The agents are working on 2 projects\. You have 1 free message left/)
  })
  it('says so when there is nothing to do', () => {
    expect(briefing({ name: 'A', waiting: [], running: 0, messagesLeft: 0 })).toMatch(/Nothing is waiting.*used all your free messages/)
  })
})

describe('activity', () => {
  const now = new Date(2026, 11, 14, 9)
  const days = dailyActivity(
    [{ messages: [
      { role: 'user', createdAt: +new Date(2026, 11, 14, 0, 5) },
      { role: 'assistant', createdAt: +new Date(2026, 11, 14, 1) },
      { role: 'user', createdAt: +new Date(2026, 11, 8, 23) },
      { role: 'user', createdAt: +new Date(2026, 11, 7, 23) }, // too old
    ] }], 7, now)
  it('counts only the user messages of the last seven days', () => {
    expect(days.map((d) => d.count)).toEqual([1, 0, 0, 0, 0, 0, 1])
  })
  it('exposes every value to screen readers', () => {
    render(<ActivityChart days={days} />)
    expect(screen.getByRole('list', { name: '2 messages sent in the last 7 days' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(7)
  })
})

describe('robot', () => {
  it('builds valid head and body shapes', () => {
    for (const g of [headGeometry(), torsoGeometry()])
      for (const name of ['position', 'normal']) expect(Array.from(g.getAttribute(name).array).every(Number.isFinite)).toBe(true)
    headGeometry().computeBoundingBox()
    expect(headGeometry().boundingBox!.max.x).toBeCloseTo(HEAD.rx, 2)
  })
  it('raises one arm to wave and eases into a pose', () => {
    expect(poseFor('idle', 1, 0, true, 0).out).toBeGreaterThan(1.5)
    expect(poseFor('idle', -1, 0, true, 0).out).toBeLessThan(0.5)
    const pose = { ...REST }
    blendPose(pose, { lift: -1, out: 1.3, bend: -1.4, turn: 0.88 }, 0.5)
    expect(pose.lift).toBeCloseTo(-0.5)
    expect(pose.out).toBeCloseTo(0.8)
  })
})

it('dashboard: question goes to chat, and an unreachable factory is explained', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  renderAt('/signup')
  await userEvent.type(screen.getByLabelText('Full name'), 'Asha Rao')
  await userEvent.type(screen.getByLabelText('Email'), 'asha@example.com')
  await userEvent.type(screen.getByLabelText('Password'), 'Sup3r-secret!')
  await userEvent.type(screen.getByLabelText('Confirm password'), 'Sup3r-secret!')
  await userEvent.click(screen.getByRole('button', { name: /create account/i }))
  await userEvent.click(await screen.findByRole('button', { name: /enter workspace/i }))

  expect(await screen.findByText(/Software Factory is not reachable/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /hear your briefing/i }))
  expect(screen.getByText(/You have 100 free messages left/)).toBeInTheDocument()

  await userEvent.type(screen.getByLabelText('Ask Nova'), 'What time is it?{Enter}')
  expect(await screen.findByRole('heading', { level: 1, name: 'What time is it?' })).toBeInTheDocument()
})
