import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  Bot,
  FileText,
  MessagesSquare,
  Mic,
  Network,
  ShieldCheck,
  Users,
} from 'lucide-react'

/**
 * Marketing copy for the landing page. Pricing must match the backend plan
 * table once billing exists — the page will then load it from the API.
 */
export interface Feature {
  slug: string
  icon: LucideIcon
  title: string
  body: string
  details: string[]
  plans: string[]
  /** 'live' features open in the app; 'soon' ones show a waitlist page. */
  status: 'live' | 'soon'
  appPath: string
}

export interface Plan {
  name: string
  price: string
  period: string
  blurb: string
  points: string[]
  highlighted?: boolean
}

export interface Faq {
  q: string
  a: string
}

const ALL = ['Free', 'Starter', 'Pro', 'Business', 'Enterprise']

export const features: Feature[] = [
  {
    slug: 'chat',
    icon: MessagesSquare,
    title: 'AI chat with memory',
    body: 'Conversations are saved per workspace so you can pick up where you left off.',
    details: [
      'Chat history is saved per workspace and searchable',
      'Continue any earlier conversation with its full context',
      'Rename, pin and delete conversations',
    ],
    plans: ALL,
    status: 'live',
    appPath: '/app/chat',
  },
  {
    slug: 'models',
    icon: Network,
    title: 'Choose your model',
    body: 'One gateway for Gemini today and other providers or local models later.',
    details: [
      'Google Gemini available from day one',
      'Other providers and local models can be added later',
      'Switch models without losing your conversations',
    ],
    plans: ALL,
    status: 'live',
    appPath: '/app/settings',
  },
  {
    slug: 'documents',
    icon: FileText,
    title: 'Ask your documents',
    body: 'Upload PDFs and get answers grounded in your own files, with sources.',
    details: [
      'Attach a PDF, image or text file to any chat',
      'Answers quote the pages they came from',
      'Files are sent only with your question, never shared',
    ],
    plans: ['Starter', 'Pro', 'Business', 'Enterprise'],
    status: 'live',
    appPath: '/app/chat',
  },
  {
    slug: 'voice',
    icon: Mic,
    title: 'Voice assistant',
    body: 'Speak your question and hear the answer back, on web and mobile.',
    details: ['Ask questions by speaking', 'Hear answers read aloud', 'Works in Chrome and Edge on desktop and Android'],
    plans: ['Pro', 'Business', 'Enterprise'],
    status: 'live',
    appPath: '/app/voice',
  },
  {
    slug: 'agents',
    icon: Bot,
    title: 'Agents with guardrails',
    body: 'Agents use only the tools you allow and ask before sensitive actions.',
    details: [
      'Choose exactly which tools an agent may use',
      'Sensitive actions wait for your approval',
      'Every agent action is recorded in the audit log',
    ],
    plans: ['Pro', 'Business', 'Enterprise'],
    status: 'soon',
    appPath: '/app/agents',
  },
  {
    slug: 'teams',
    icon: Users,
    title: 'Team workspaces',
    body: 'Organise projects, invite teammates and control access with roles.',
    details: ['Invite teammates by email', 'Owner, admin and member roles', 'Separate workspaces for separate projects'],
    plans: ['Business', 'Enterprise'],
    status: 'soon',
    appPath: '/app/teams',
  },
  {
    slug: 'usage',
    icon: BarChart3,
    title: 'Clear usage and billing',
    body: 'See exactly what you have used against your plan limits.',
    details: [
      'Live usage against your plan limits',
      'Pay in rupees; invoices downloadable from the billing page',
      'Upgrade, downgrade or cancel at any time',
    ],
    plans: ALL,
    status: 'live',
    appPath: '/app/usage',
  },
  {
    slug: 'security',
    icon: ShieldCheck,
    title: 'Security first',
    body: 'Isolated customer data, audit logs and encryption in transit and at rest.',
    details: [
      "Each customer's data is isolated from every other customer",
      'Audit logs of important actions',
      'Encryption in transit and at rest',
    ],
    plans: ALL,
    status: 'live',
    appPath: '/app/settings',
  },
]

export const featureBySlug = (slug: string | undefined) => features.find((f) => f.slug === slug)

export const plans: Plan[] = [
  { name: 'Free', price: '₹0', period: 'forever', blurb: 'Try Nova AI', points: ['AI chat', 'Limited monthly usage', 'Community support'] },
  { name: 'Starter', price: '₹499', period: '/month', blurb: 'For individuals', points: ['Everything in Free', 'Higher usage limits', 'Document Q&A'] },
  {
    name: 'Pro',
    price: '₹1,499',
    period: '/month',
    blurb: 'For professionals',
    points: ['Everything in Starter', 'Voice assistant', 'AI agents', 'Priority support'],
    highlighted: true,
  },
  {
    name: 'Business',
    price: '₹4,999',
    period: '/month',
    blurb: 'For teams',
    points: ['Everything in Pro', 'Team workspaces and roles', 'API integrations', 'Audit logs'],
  },
  { name: 'Enterprise', price: 'Custom', period: '', blurb: 'For organisations', points: ['Custom limits', 'Custom AI integrations', 'Dedicated onboarding'] },
]

export const faqs: Faq[] = [
  {
    q: 'Which AI models does Nova AI use?',
    a: 'Nova AI starts with Google Gemini and is built so other providers and local models can be added without changing your workspace.',
  },
  {
    q: 'Is my data used to train AI models?',
    a: 'Your workspace data stays isolated from other customers. Provider data terms are listed in our privacy policy.',
  },
  { q: 'Can I cancel anytime?', a: 'Yes. Paid plans can be cancelled from the billing page and stay active until the period ends.' },
  { q: 'Do you build custom AI solutions?', a: 'Yes. Enterprise customers can request custom assistants, integrations and deployments.' },
]
