'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect } from 'react';
import { api, ApiError } from './api';
import { readyForSignOut, tellSignedOut } from './signedOut';

export type Term = { singular: string; plural: string };

export type NavModule = {
  key: string;
  name: string;
  color: string;
  icon: string;
  built: boolean;
  href: string;
  items: Array<{ label: string; href: string }>;
};

export type Me = {
  /** Signed in with a temporary password — they choose their own before anything else. */
  mustChangePassword?: boolean;
  kind: 'platform' | 'college' | 'none';
  now: string;
  timezone: string;
  personaSwitcher: boolean;
  user: {
    id: string;
    name: string;
    email: string;
    initials: string;
    title: string;
    kind: 'STUDENT' | 'FACULTY' | 'STAFF' | null;
    departmentId?: string | null;
    department?: { code: string; name: string } | null;
  };
  college: null | {
    id: string;
    name: string;
    shortName: string;
    code: string;
    slug: string;
    type: string;
    brandColor: string;
    academicYear: string;
    timezone: string;
    stage: string;
    initials: string;
    emailDomain: string | null;
  };
  modules: NavModule[];
  moreModules: number;
  permissions: string[];
  scopes: Record<string, string>;
  roles: Array<{ key: string; name: string }>;
  isCollegeAdmin?: boolean;
  /** People access through module roles only (Hall Incharge …) → People and Add person are limited to these modules. */
  peopleCategories?: string[] | null;
  terms: Record<string, Term>;
  optedOut: string[];
  setup?: { done: number; total: number } | null;
};

export const ME_KEY = ['me'] as const;

export function useMe(opts: { redirect?: boolean } = { redirect: true }) {
  const router = useRouter();
  // Busy (503) is not signed out: the shell can't draw without this, so it keeps trying until the server answers.
  const q = useQuery({
    queryKey: ME_KEY,
    queryFn: () => api.get<Me>('/me'),
    staleTime: 60_000,
    retry: (count, err) => (err instanceof ApiError && err.status === 503) || (!(err instanceof ApiError && err.status < 500) && count < 2),
  });
  const unauth = q.error instanceof ApiError && q.error.status === 401;
  useEffect(() => {
    if (opts.redirect !== false && unauth) {
      const next = typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';
      router.replace(`/sign-in?next=${encodeURIComponent(next)}`);
    }
  }, [unauth, opts.redirect, router]);
  return q;
}

/** Permission check for UI only — the server always enforces. */
export function useCan() {
  const { data } = useMe();
  return useCallback(
    (perm: string) => {
      if (!data) return false;
      return data.permissions.includes(perm);
    },
    [data],
  );
}

/** useTerm('label.department') → "Department"; { plural, lower } options. */
export function useTerm() {
  const { data } = useMe();
  return useCallback(
    (key: string, opts: { plural?: boolean; lower?: boolean } = {}) => {
      const fallback = key.replace(/^label\./, '').replace(/_/g, ' ');
      const t = data?.terms[key] ?? { singular: fallback.charAt(0).toUpperCase() + fallback.slice(1), plural: `${fallback}s` };
      const v = opts.plural ? t.plural : t.singular;
      return opts.lower ? v.toLowerCase() : v;
    },
    [data],
  );
}

export function useSignOut() {
  const qc = useQueryClient();
  const router = useRouter();
  return useCallback(async () => {
    // Windows with work in hand finish it first — an exercise open in its own tab saves its answers.
    await readyForSignOut();
    await fetch('/api/auth/sign-out', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => undefined);
    // Every other window of the app hears of it and closes — an exercise open in its own tab too.
    tellSignedOut();
    qc.clear();
    router.replace('/sign-in');
  }, [qc, router]);
}
