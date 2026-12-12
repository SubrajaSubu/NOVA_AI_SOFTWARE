import { Navigate, Route, Routes } from 'react-router-dom'
import { FactoryProvider } from './FactoryContext'
import { AgentsPage } from './pages/AgentsPage'
import { CreateProject } from './pages/CreateProject'
import { FactoryDashboard } from './pages/FactoryDashboard'
import { ProjectLayout } from './pages/ProjectLayout'
import { ProjectsPage } from './pages/ProjectsPage'
import {
  ActivityTab, ArchitectureTab, BugsTab, DeliveryTab, DeploymentTab, DevelopmentTab, OverviewTab, PrototypeTab, QATab, RequirementsTab,
} from './pages/tabs'
import './tailwind.css'

/** Everything under /app/factory/* (lazy-loaded, so chat and voice never load factory code). */
export default function FactoryRoutes() {
  return (
    <FactoryProvider>
      <div className="px-4 py-6 sm:px-8">
        <Routes>
          <Route index element={<FactoryDashboard />} />
          <Route path="new" element={<CreateProject />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="projects/:id" element={<ProjectLayout />}>
            <Route index element={<OverviewTab />} />
            <Route path="requirements" element={<RequirementsTab />} />
            <Route path="architecture" element={<ArchitectureTab />} />
            <Route path="prototype" element={<PrototypeTab />} />
            <Route path="development" element={<DevelopmentTab />} />
            <Route path="qa" element={<QATab />} />
            <Route path="bugs" element={<BugsTab />} />
            <Route path="delivery" element={<DeliveryTab />} />
            <Route path="deployment" element={<DeploymentTab />} />
            <Route path="activity" element={<ActivityTab />} />
          </Route>
          <Route path="*" element={<Navigate to="/app/factory" replace />} />
        </Routes>
      </div>
    </FactoryProvider>
  )
}

/** /app/agents: the agent monitor (shares the factory context). */
export function AgentsRoute() {
  return (
    <FactoryProvider>
      <div className="px-4 py-6 sm:px-8">
        <AgentsPage />
      </div>
    </FactoryProvider>
  )
}
