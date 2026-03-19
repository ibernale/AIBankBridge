import { useState, useEffect, useCallback } from 'react';

const API_BASE = '/mcp';
const API_KEY = import.meta.env.VITE_BANKBRIDGE_API_KEY ?? '';

interface FetchOptions {
  method?: string;
  body?: unknown;
}

async function apiFetch<T>(path: string, options?: FetchOptions): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (API_KEY) {
    headers['X-API-Key'] = API_KEY;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body ? JSON.stringify(options.body) : undefined,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error((error as { error?: string }).error ?? `HTTP ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useApiGet<T>(path: string | null): ApiState<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [error, setError] = useState<string | null>(null);
  const [trigger, setTrigger] = useState(0);

  const refetch = useCallback(() => setTrigger(t => t + 1), []);

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    setLoading(true);
    setError(null);

    apiFetch<T>(path)
      .then(result => {
        if (!cancelled) {
          setData(result);
          setLoading(false);
        }
      })
      .catch(err => {
        if (!cancelled) {
          setError((err as Error).message);
          setLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [path, trigger]);

  return { data, loading, error, refetch };
}

export function useApiPost<TInput, TOutput>(): {
  execute: (path: string, body: TInput) => Promise<TOutput>;
  loading: boolean;
  error: string | null;
} {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const execute = useCallback(async (path: string, body: TInput): Promise<TOutput> => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<TOutput>(path, { method: 'POST', body });
      setLoading(false);
      return result;
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      setLoading(false);
      throw err;
    }
  }, []);

  return { execute, loading, error };
}

export { apiFetch };
