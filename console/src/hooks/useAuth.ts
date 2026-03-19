import { useState, useEffect, useCallback } from 'react';

const API_BASE = '/api';

export interface AuthUser {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: string;
}

interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({
    user: null,
    accessToken: null,
    isAuthenticated: false,
    isLoading: true,
  });

  // Restore session from localStorage on mount
  useEffect(() => {
    const stored = localStorage.getItem('bb_auth');
    if (stored) {
      try {
        const { user, accessToken } = JSON.parse(stored);
        setState({ user, accessToken, isAuthenticated: true, isLoading: false });
      } catch {
        localStorage.removeItem('bb_auth');
        setState(s => ({ ...s, isLoading: false }));
      }
    } else {
      setState(s => ({ ...s, isLoading: false }));
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Login failed');
    }
    const data = await res.json();
    const auth = { user: data.user, accessToken: data.accessToken };
    localStorage.setItem('bb_auth', JSON.stringify(auth));
    localStorage.setItem('bb_refresh', data.refreshToken);
    setState({ ...auth, isAuthenticated: true, isLoading: false });
    return data;
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    const res = await fetch(`${API_BASE}/tenants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password }),
    });
    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error ?? 'Signup failed');
    }
    const data = await res.json();
    // Auto-login after signup
    await login(email, password);
    return data;
  }, [login]);

  const logout = useCallback(() => {
    localStorage.removeItem('bb_auth');
    localStorage.removeItem('bb_refresh');
    setState({ user: null, accessToken: null, isAuthenticated: false, isLoading: false });
  }, []);

  const refreshToken = useCallback(async () => {
    const stored = localStorage.getItem('bb_refresh');
    if (!stored) return false;
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: stored }),
      });
      if (!res.ok) { logout(); return false; }
      const data = await res.json();
      const auth = { user: state.user, accessToken: data.accessToken };
      localStorage.setItem('bb_auth', JSON.stringify(auth));
      localStorage.setItem('bb_refresh', data.refreshToken);
      setState(s => ({ ...s, accessToken: data.accessToken }));
      return true;
    } catch {
      logout();
      return false;
    }
  }, [state.user, logout]);

  /** Get Authorization header for API calls */
  const getAuthHeader = useCallback((): Record<string, string> => {
    if (state.accessToken) {
      return { 'Authorization': `Bearer ${state.accessToken}` };
    }
    return {};
  }, [state.accessToken]);

  return {
    ...state,
    login,
    signup,
    logout,
    refreshToken,
    getAuthHeader,
  };
}
