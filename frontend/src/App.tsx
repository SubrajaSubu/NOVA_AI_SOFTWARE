import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from './app/AppShell'
import { ChatPage } from './app/ChatPage'
import { ComingSoonPage } from './app/ComingSoonPage'
import { DashboardPage } from './app/DashboardPage'
import { SettingsPage } from './app/SettingsPage'
import { UsagePage } from './app/UsagePage'
import { VoicePage } from './app/VoicePage'
import { useAuth } from './auth/context'
import { RequireAuth } from './auth/RequireAuth'
import { FeaturePage } from './pages/FeaturePage'
import { LandingPage } from './pages/LandingPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { LoginPage } from './pages/auth/LoginPage'
import { SignupPage } from './pages/auth/SignupPage'
import { WorkspaceProvider } from './workspace/WorkspaceProvider'

// Software Factory: lazy so the chat and voice experience never loads its code.
const FactoryRoutes = lazy(() => import('./factory/FactoryRoutes'))
const AgentsRoute = lazy(() => import('./factory/FactoryRoutes').then((m) => ({ default: m.AgentsRoute })))
const factory = (el: React.ReactNode) => <Suspense fallback={<p className="muted" style={{ padding: 32 }}>Loading…</p>}>{el}</Suspense>

function Workspace({ children }: { children: React.ReactNode }) {
  const { user } = useAuth()
  // Keyed by user so switching accounts never mixes stored chats.
  return (
    <RequireAuth>
      <WorkspaceProvider key={user?.id}>{children}</WorkspaceProvider>
    </RequireAuth>
  )
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/features/:slug" element={<FeaturePage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/app/voice" element={<Workspace><VoicePage /></Workspace>} />
      <Route path="/app" element={<Workspace><AppShell /></Workspace>}>
        <Route index element={<DashboardPage />} />
        <Route path="chat" element={<ChatPage />} />
        <Route path="chat/:id" element={<ChatPage />} />
        <Route path="factory/*" element={factory(<FactoryRoutes />)} />
        <Route path="agents" element={factory(<AgentsRoute />)} />
        <Route path="teams" element={<ComingSoonPage slug="teams" />} />
        <Route path="usage" element={<UsagePage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
