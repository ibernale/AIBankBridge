import { useEffect, useState } from 'react'
import { Loader2, CheckCircle, AlertCircle, X } from 'lucide-react'
import { useTaskProgress } from '../hooks/useTaskProgress'
import type { TaskProgressStatus } from '../hooks/useTaskProgress'

interface ProgressModalProps {
  taskId: string
  title: string
  onComplete?: () => void
  onClose?: () => void
}

const statusConfig: Record<TaskProgressStatus, { icon: typeof Loader2; color: string; label: string }> = {
  pending: { icon: Loader2, color: 'text-slate-400', label: 'Queued...' },
  active: { icon: Loader2, color: 'text-blue-400', label: 'Processing...' },
  completed: { icon: CheckCircle, color: 'text-green-400', label: 'Completed' },
  failed: { icon: AlertCircle, color: 'text-red-400', label: 'Failed' },
}

export default function ProgressModal({ taskId, title, onComplete, onClose }: ProgressModalProps) {
  const { progress, phase, message, status, streamedTokens } = useTaskProgress(taskId)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (status === 'active' || status === 'pending') {
      const interval = setInterval(() => setElapsed(e => e + 1), 1000)
      return () => clearInterval(interval)
    }
  }, [status])

  useEffect(() => {
    if (status === 'completed' && onComplete) onComplete()
  }, [status, onComplete])

  const cfg = statusConfig[status]
  const Icon = cfg.icon

  return (
    <div className="bg-slate-800 rounded-lg border border-slate-700 p-4 space-y-3" role="dialog" aria-modal="true" aria-labelledby={`progress-title-${taskId}`} aria-live="polite">
      <div className="flex items-center justify-between">
        <h4 id={`progress-title-${taskId}`} className="text-sm font-medium text-slate-200">{title}</h4>
        {onClose && (status === 'completed' || status === 'failed') && (
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300" aria-label="Close progress dialog">
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Icon size={16} className={`${cfg.color} ${status === 'active' || status === 'pending' ? 'animate-spin' : ''}`} aria-hidden="true" />
        <span className={`text-sm ${cfg.color}`}>{cfg.label}</span>
        {elapsed > 0 && status === 'active' && (
          <span className="text-xs text-slate-500 ml-auto">{elapsed}s</span>
        )}
      </div>

      {progress > 0 && (
        <div>
          <div className="flex justify-between text-xs text-slate-400 mb-1">
            <span>{phase}</span>
            <span>{progress}%</span>
          </div>
          <div className="w-full bg-slate-700 rounded-full h-1.5" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={`Task progress: ${progress}%`}>
            <div
              className={`h-1.5 rounded-full transition-all ${status === 'completed' ? 'bg-green-500' : status === 'failed' ? 'bg-red-500' : 'bg-blue-500'}`}
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
      )}

      {message && <p className="text-xs text-slate-500">{message}</p>}

      {streamedTokens && (
        <div className="bg-slate-900 rounded p-2 text-xs text-slate-400 font-mono max-h-20 overflow-y-auto whitespace-pre-wrap">
          {streamedTokens}
        </div>
      )}
    </div>
  )
}
