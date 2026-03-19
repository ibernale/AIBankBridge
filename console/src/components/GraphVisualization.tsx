import { useMemo } from 'react'
import { GitBranch } from 'lucide-react'

interface BankData {
  name: string
  categories: string[]
}

interface GraphNode {
  id: string
  label: string
  type: 'bank' | 'category'
  x: number
  y: number
  color: string
}

interface GraphEdge {
  source: string
  target: string
}

const TYPE_COLORS = {
  bank: '#3b82f6',
  category: '#f59e0b',
}

function buildGraph(banks: BankData[]): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []

  if (!banks || banks.length === 0) return { nodes, edges }

  // Collect all unique categories
  const allCategories = [...new Set(banks.flatMap(b => b.categories ?? []))].filter(c => c !== 'other')

  // Layout: banks on the left, categories on the right
  const bankSpacing = Math.min(80, 400 / Math.max(banks.length, 1))
  const catSpacing = Math.min(80, 400 / Math.max(allCategories.length, 1))
  const bankStartY = Math.max(40, (480 - banks.length * bankSpacing) / 2)
  const catStartY = Math.max(40, (480 - allCategories.length * catSpacing) / 2)

  banks.forEach((bank, i) => {
    nodes.push({
      id: `bank-${i}`,
      label: bank.name,
      type: 'bank',
      x: 120,
      y: bankStartY + i * bankSpacing,
      color: TYPE_COLORS.bank,
    })
  })

  allCategories.forEach((cat, i) => {
    nodes.push({
      id: `cat-${cat}`,
      label: cat,
      type: 'category',
      x: 500,
      y: catStartY + i * catSpacing,
      color: TYPE_COLORS.category,
    })
  })

  // Edges: bank → category (only if bank has that category)
  banks.forEach((bank, bi) => {
    (bank.categories ?? []).forEach(cat => {
      if (cat !== 'other' && allCategories.includes(cat)) {
        edges.push({ source: `bank-${bi}`, target: `cat-${cat}` })
      }
    })
  })

  return { nodes, edges }
}

export default function GraphVisualization({ banks }: { banks: BankData[] }) {
  const { nodes, edges } = useMemo(() => buildGraph(banks), [banks])

  const svgHeight = Math.max(200, Math.max(banks.length, 5) * 80 + 60)

  return (
    <div className="bg-slate-800 rounded-lg border border-slate-700 p-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <GitBranch size={18} className="text-blue-400" />
          <h3 className="font-semibold">Knowledge Graph</h3>
        </div>
        <div className="flex gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <div className="w-3 h-3 rounded-full" style={{ background: TYPE_COLORS.bank }} />
            <span className="text-slate-400">Banks ({banks.length})</span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="w-3 h-3 rounded-full" style={{ background: TYPE_COLORS.category }} />
            <span className="text-slate-400">Categories</span>
          </div>
        </div>
      </div>

      <svg viewBox={`0 0 620 ${svgHeight}`} className="w-full h-auto" style={{ minHeight: 150 }}>
        {edges.map((edge, i) => {
          const source = nodes.find(n => n.id === edge.source)
          const target = nodes.find(n => n.id === edge.target)
          if (!source || !target) return null
          return (
            <line
              key={`edge-${i}`}
              x1={source.x} y1={source.y}
              x2={target.x} y2={target.y}
              stroke="#334155" strokeWidth={1.5} opacity={0.5}
            />
          )
        })}

        {nodes.map(node => (
          <g key={node.id}>
            <circle
              cx={node.x} cy={node.y}
              r={node.type === 'bank' ? 16 : 12}
              fill={node.color} opacity={0.85}
            />
            <text
              x={node.x}
              y={node.y + (node.type === 'bank' ? 28 : 22)}
              textAnchor="middle"
              fill="#94a3b8" fontSize={10} fontFamily="system-ui"
            >
              {node.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}
