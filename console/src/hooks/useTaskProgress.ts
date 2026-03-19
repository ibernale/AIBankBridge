import { useState, useEffect, useCallback } from 'react';
import { useSSE } from './useSSE.js';

export type TaskProgressStatus = 'pending' | 'active' | 'completed' | 'failed';

interface UseTaskProgressReturn {
  progress: number;
  phase: string;
  message: string;
  streamedTokens: string;
  status: TaskProgressStatus;
  connected: boolean;
}

/**
 * Higher-level hook for tracking async task progress via SSE.
 * Filters events by taskId and provides a clean interface for UI components.
 */
export function useTaskProgress(taskId?: string): UseTaskProgressReturn {
  const { events, connected } = useSSE('tasks');
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState('');
  const [message, setMessage] = useState('');
  const [streamedTokens, setStreamedTokens] = useState('');
  const [status, setStatus] = useState<TaskProgressStatus>('pending');

  useEffect(() => {
    if (!taskId) return;

    for (const event of events) {
      const eventTaskId = event.data['taskId'] as string;
      if (eventTaskId !== taskId) continue;

      switch (event.type) {
        case 'task:created':
          setStatus('pending');
          setProgress(0);
          setPhase('queued');
          setMessage('Task queued...');
          break;

        case 'task:progress':
          setStatus('active');
          setProgress(event.data['progress'] as number ?? 0);
          setPhase(event.data['phase'] as string ?? '');
          setMessage(event.data['message'] as string ?? '');
          // Handle streaming tokens
          if (event.data['data'] && (event.data['data'] as Record<string, unknown>)['type'] === 'token') {
            setStreamedTokens(prev => prev + (event.data['message'] as string ?? ''));
          }
          break;

        case 'task:completed':
          setStatus('completed');
          setProgress(100);
          setPhase('complete');
          setMessage('Task completed');
          break;

        case 'task:failed':
          setStatus('failed');
          setPhase('error');
          setMessage(event.data['error'] as string ?? 'Task failed');
          break;
      }
    }
  }, [events, taskId]);

  const reset = useCallback(() => {
    setProgress(0);
    setPhase('');
    setMessage('');
    setStreamedTokens('');
    setStatus('pending');
  }, []);

  return { progress, phase, message, streamedTokens, status, connected };
}

/**
 * Submit a task to the backend and return the taskId for tracking.
 */
export async function submitTask(taskType: string, input: Record<string, unknown>, tenantId: string = 'default'): Promise<string | null> {
  try {
    const response = await fetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId, taskType, input }),
    });

    if (!response.ok) return null;

    const data = await response.json() as { taskId: string };
    return data.taskId;
  } catch {
    return null;
  }
}
