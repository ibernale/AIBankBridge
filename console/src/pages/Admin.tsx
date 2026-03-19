import { useState } from 'react'
import { AdminLayout } from '../components/admin/AdminLayout'
import type { AdminPage } from '../components/admin/AdminLayout'
import AdminDashboardPage from './admin/AdminDashboardPage'
import AdminMetricsPage from './admin/AdminMetricsPage'
import AdminGrafanaPage from './admin/AdminGrafanaPage'
import AdminPipelinesPage from './admin/AdminPipelinesPage'
import AdminLogsPage from './admin/AdminLogsPage'
import AdminEvaluationPage from './admin/AdminEvaluationPage'
import AdminCallsPage from './admin/AdminCallsPage'
import AdminUsersPage from './admin/AdminUsersPage'
import AdminEnvPage from './admin/AdminEnvPage'
import AdminSystemPage from './admin/AdminSystemPage'

export default function Admin() {
  const [page, setPage] = useState<AdminPage>('dashboard')

  const content = (() => {
    switch (page) {
      case 'dashboard':        return <AdminDashboardPage />
      case 'platform/metrics': return <AdminMetricsPage />
      case 'platform/grafana': return <AdminGrafanaPage />
      case 'platform/pipelines': return <AdminPipelinesPage />
      case 'platform/logs':    return <AdminLogsPage />
      case 'ai/evaluation':    return <AdminEvaluationPage />
      case 'ai/calls':         return <AdminCallsPage />
      case 'config/users':     return <AdminUsersPage />
      case 'config/env':       return <AdminEnvPage />
      case 'config/apikeys':   return <AdminUsersPage />   // reuses keys tab
      case 'config/system':    return <AdminSystemPage />
      default:                 return <AdminDashboardPage />
    }
  })()

  return (
    <AdminLayout activePage={page} onNavigate={setPage}>
      {content}
    </AdminLayout>
  )
}
