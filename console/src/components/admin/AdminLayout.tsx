import { useState, useEffect } from 'react'
import {
  LayoutDashboard, Server, ChevronRight, Activity, BarChart2,
  ScrollText, Bot, Cpu, FileText, MessageSquare, Settings,
  Users, KeyRound, Sliders, Info, Gauge,
} from 'lucide-react'

// ---- Nav structure ----

export type AdminPage =
  | 'dashboard'
  | 'platform/metrics'
  | 'platform/grafana'
  | 'platform/pipelines'
  | 'platform/logs'
  | 'ai/evaluation'
  | 'ai/calls'
  | 'config/users'
  | 'config/env'
  | 'config/apikeys'
  | 'config/system'

interface NavChild {
  id: AdminPage
  label: string
  icon: React.ReactNode
}

interface NavSection {
  id: string
  label: string
  icon: React.ReactNode
  children?: NavChild[]
  page?: AdminPage  // leaf-only section (Dashboard)
}

const NAV_SECTIONS: NavSection[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: <LayoutDashboard size={16} />,
    page: 'dashboard',
  },
  {
    id: 'platform',
    label: 'Plataforma',
    icon: <Server size={16} />,
    children: [
      { id: 'platform/metrics', label: 'Métricas', icon: <Gauge size={14} /> },
      { id: 'platform/grafana', label: 'Grafana', icon: <BarChart2 size={14} /> },
      { id: 'platform/pipelines', label: 'Pipelines', icon: <Activity size={14} /> },
      { id: 'platform/logs', label: 'Logs', icon: <ScrollText size={14} /> },
    ],
  },
  {
    id: 'ai',
    label: 'AI / Agentes',
    icon: <Bot size={16} />,
    children: [
      { id: 'ai/evaluation', label: 'Evaluación', icon: <Cpu size={14} /> },
      { id: 'ai/calls', label: 'Llamadas LLM', icon: <MessageSquare size={14} /> },
    ],
  },
  {
    id: 'config',
    label: 'Configuración',
    icon: <Settings size={16} />,
    children: [
      { id: 'config/users', label: 'Usuarios', icon: <Users size={14} /> },
      { id: 'config/env', label: 'Variables', icon: <Sliders size={14} /> },
      { id: 'config/apikeys', label: 'API Keys', icon: <KeyRound size={14} /> },
      { id: 'config/system', label: 'Sistema', icon: <Info size={14} /> },
    ],
  },
]

// ---- Helper ----

function sectionOf(page: AdminPage): string {
  if (page === 'dashboard') return 'dashboard'
  return page.split('/')[0] ?? ''
}

// ---- Breadcrumb ----

function buildBreadcrumb(page: AdminPage): string[] {
  if (page === 'dashboard') return ['Dashboard']
  const [sectionId, childId] = page.split('/')
  const section = NAV_SECTIONS.find(s => s.id === sectionId)
  const child = section?.children?.find(c => c.id === page)
  return [section?.label ?? sectionId ?? '', child?.label ?? childId ?? '']
}

// ---- Component ----

interface AdminLayoutProps {
  activePage: AdminPage
  onNavigate: (page: AdminPage) => void
  children: React.ReactNode
}

export function AdminLayout({ activePage, onNavigate, children }: AdminLayoutProps) {
  const activeSection = sectionOf(activePage)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([activeSection]))

  // Auto-expand section when active page changes
  useEffect(() => {
    setExpanded(prev => new Set([...prev, sectionOf(activePage)]))
  }, [activePage])

  const toggle = (sectionId: string) => {
    setExpanded(prev => {
      const next = new Set(prev)
      if (next.has(sectionId)) next.delete(sectionId)
      else next.add(sectionId)
      return next
    })
  }

  const breadcrumb = buildBreadcrumb(activePage)

  return (
    <div className="flex h-full min-h-0 gap-0">
      {/* Sidebar */}
      <aside className="w-56 shrink-0 bg-slate-800/60 border-r border-slate-700 flex flex-col pt-2 pb-4 rounded-l-xl overflow-y-auto">
        <div className="px-3 mb-3">
          <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">Admin</span>
        </div>

        <nav className="flex flex-col gap-0.5 px-2">
          {NAV_SECTIONS.map(section => {
            const isLeaf = !section.children
            const isActive = isLeaf && activePage === section.page
            const isSectionActive = !isLeaf && sectionOf(activePage) === section.id
            const isOpen = expanded.has(section.id)

            return (
              <div key={section.id}>
                {/* Section header */}
                <button
                  onClick={() => {
                    if (isLeaf && section.page) {
                      onNavigate(section.page)
                    } else {
                      toggle(section.id)
                    }
                  }}
                  className={`
                    w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-all
                    ${isActive
                      ? 'bg-blue-600 text-white'
                      : isSectionActive
                        ? 'bg-slate-700/80 text-slate-100'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
                    }
                  `}
                >
                  <span className="shrink-0">{section.icon}</span>
                  <span className="flex-1 text-left">{section.label}</span>
                  {!isLeaf && (
                    <ChevronRight
                      size={13}
                      className={`shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
                    />
                  )}
                </button>

                {/* Children */}
                {!isLeaf && isOpen && (
                  <div className="ml-3 mt-0.5 mb-1 flex flex-col gap-0.5 border-l border-slate-700 pl-2">
                    {section.children!.map(child => (
                      <button
                        key={child.id}
                        onClick={() => onNavigate(child.id)}
                        className={`
                          w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-xs font-medium transition-all
                          ${activePage === child.id
                            ? 'bg-blue-600/80 text-white'
                            : 'text-slate-400 hover:text-slate-200 hover:bg-slate-700/50'
                          }
                        `}
                      >
                        <span className="shrink-0">{child.icon}</span>
                        {child.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </nav>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Breadcrumb */}
        <div className="flex items-center gap-1.5 px-6 py-3 border-b border-slate-700/50 text-xs text-slate-500">
          <span className="text-slate-400 font-medium">Admin</span>
          {breadcrumb.map((crumb, i) => (
            <span key={i} className="flex items-center gap-1.5">
              <ChevronRight size={11} className="text-slate-600" />
              <span className={i === breadcrumb.length - 1 ? 'text-slate-300' : 'text-slate-500'}>
                {crumb}
              </span>
            </span>
          ))}
        </div>

        {/* Page content */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {children}
        </div>
      </div>
    </div>
  )
}

// Re-export FileText so page files can use it
export { FileText }
