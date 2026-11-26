/**
 * Who's signed in. `/me` answers with the account (401 = signed out). Signing in uses the server's email + password
 * sign-in; in development, "Try the demo student" uses the server's persona switcher (only when it's switched on).
 * Students and staff sign in (what each sees follows their kind and permissions); any other account is signed back out.
 */
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { api, ApiError } from './api';
import type { Me } from './types';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (n, e) => !(e instanceof ApiError && e.status < 500 && e.status !== 0) && n < 2, staleTime: 20_000 } },
});

type Session = {
  me: Me | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInDemo: () => Promise<void>;
  signOut: () => Promise<void>;
  demoAvailable: boolean;
};
const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.get<Me>('/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 60_000,
  });
  // The persona switcher only exists on a development server.
  const demo = useQuery({ queryKey: ['demo'], queryFn: () => api.get<{ personas: { key: string; available: boolean }[] }>('/dev/personas').then((r) => r.personas.some((p) => p.key === 'student' && p.available)).catch(() => false), staleTime: Infinity });

  const value = useMemo<Session>(() => {
    const loadMe = async () => {
      const m = await qc.fetchQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/me'), staleTime: 0 });
      // Students and staff sign in; what each sees follows their kind and permissions.
      if (m.user.kind !== 'STUDENT' && m.user.kind !== 'STAFF') {
        await api.post('/auth/sign-out').catch(() => undefined);
        qc.setQueryData(['me'], null);
        throw new ApiError(403, 'NOT_STUDENT', 'This app is for students and staff. Use Kalvi on the web for this account.');
      }
    };
    return {
      me: me.data ?? null,
      loading: me.isLoading,
      demoAvailable: !!demo.data,
      signIn: async (email, password) => {
        await api.post('/auth/sign-in/email', { email: email.trim(), password, rememberMe: true });
        await loadMe();
      },
      signInDemo: async () => {
        await api.post('/dev/persona', { key: 'student' });
        await loadMe();
      },
      signOut: async () => {
        await api.post('/auth/sign-out').catch(() => undefined);
        qc.clear();
        qc.setQueryData(['me'], null);
      },
    };
  }, [me.data, me.isLoading, demo.data, qc]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
