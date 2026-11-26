'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Spinner } from '@/components/ui';
import { AuthShell } from '@/components/auth/AuthShell';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Me } from '@/lib/session';

const schema = z.object({
  email: z.string().trim().min(1, 'Enter your email').email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
  remember: z.boolean(),
});
type Form = z.infer<typeof schema>;
type Persona = { key: string; label: string; hint: string; available: boolean };
/** A deactivated account: signing in is refused with this, and a tab signed out live lands here saying it. */
const DEACTIVATED = 'Your account is deactivated. Please contact your administrator.';

const PERSONA_TONE: Record<string, string> = {
  super_admin: '#17181B',
  college_admin: '#1F3B6E',
  hod: '#4A58B8',
  placement_officer: '#B5602A',
  faculty: '#2C7A8A',
  student: '#1D5D52',
};

function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(params.get('reason') === 'deactivated' ? DEACTIVATED : null);
  const [shake, setShake] = useState(0);
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { remember: true } });

  const next = params.get('next');
  const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : null;
  const go = async () => {
    qc.clear();
    const me = await api.get<Me>('/me');
    router.replace(safeNext ?? (me.kind === 'platform' ? '/platform' : me.user.kind === 'STUDENT' ? '/me' : '/home'));
  };
  const fail = (msg: string) => {
    setError(msg);
    setShake((s) => s + 1);
  };

  const onSubmit = handleSubmit(
    async (v) => {
      setError(null);
      try {
        await api.post('/auth/sign-in/email', { email: v.email, password: v.password, rememberMe: v.remember });
        await go();
      } catch (e) {
        if (e instanceof ApiError && e.status === 429) fail(e.message);
        else if (e instanceof ApiError && e.code === 'ACCOUNT_DEACTIVATED') fail(e.message || DEACTIVATED);
        else if (e instanceof ApiError && (e.status === 401 || e.code === 'INVALID_EMAIL_OR_PASSWORD')) fail('That email and password don’t match. Check both and try again.');
        else fail(e instanceof Error ? e.message : 'Could not sign in');
      }
    },
    () => setShake((s) => s + 1),
  );

  // Dev-only demo accounts (the endpoint is 404 in production, so this simply hides).
  const personas = useQuery({ queryKey: ['dev', 'personas', 'public'], queryFn: () => api.get<{ personas: Persona[] }>('/dev/personas'), retry: false, staleTime: Infinity });
  const persona = useMutation({
    mutationFn: (key: string) => api.post<{ redirect: string }>('/dev/persona', { key }),
    onSuccess: async (r) => {
      qc.clear();
      router.replace(safeNext ?? r.redirect);
    },
    onError: (e: Error) => fail(e.message),
  });

  return (
    <AuthShell>
      <div className="flex flex-col gap-7">
        <div className="flex flex-col gap-2">
          <h1 className="text-[28px] font-semibold leading-[34px] tracking-[-.02em]">Welcome back</h1>
          <p className="text-14 text-ink-3">Sign in to your college workspace.</p>
        </div>

        <form key={shake} onSubmit={onSubmit} noValidate className={cx('flex flex-col gap-4', shake > 0 && 'animate-shake')}>
          {error && (
            <div role="alert" className="flex items-start gap-2.5 rounded-10 border border-danger/20 bg-danger-wash px-3 py-2.5 text-13 text-danger">
              <Icon name="warn" className="mt-0.5" />
              {error}
            </div>
          )}
          <LabeledInput label="Email" error={formState.errors.email?.message} icon="mail">
            {(id, cls) => <input id={id} type="email" autoComplete="email" autoFocus placeholder="you@college.edu.in" className={cls} {...register('email')} />}
          </LabeledInput>
          <LabeledInput
            label="Password"
            error={formState.errors.password?.message}
            icon="lock"
            hint={
              <Link href="/forgot-password" className="text-125 font-medium text-accent hover:underline">
                Forgot password?
              </Link>
            }
            right={
              <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="inline-flex h-8 w-8 items-center justify-center rounded-7 text-ink-4 hover:bg-shell hover:text-ink">
                <Icon d={show ? 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M1 1l22 22' : 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'} size={16} />
              </button>
            }
          >
            {(id, cls) => (
              <input
                id={id}
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••"
                onKeyUp={(e) => setCaps(e.getModifierState('CapsLock'))}
                className={cls}
                {...register('password')}
              />
            )}
          </LabeledInput>
          {caps && (
            <span className="-mt-2 flex items-center gap-1.5 text-12 text-warn-ink">
              <Icon name="warn" size={13} /> Caps Lock is on
            </span>
          )}
          <label className="flex cursor-pointer select-none items-center gap-2.5 text-13 text-ink-2">
            <input type="checkbox" className="h-4 w-4 cursor-pointer rounded-4 accent-[#17181B]" {...register('remember')} />
            Keep me signed in for 7 days
          </label>
          <button
            type="submit"
            disabled={formState.isSubmitting}
            className="group relative mt-1 flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-10 bg-ink text-14 font-medium text-white shadow-[0_8px_24px_rgba(23,24,27,.22)] transition-[background,transform,box-shadow] hover:bg-ink-hover hover:shadow-[0_12px_30px_rgba(23,24,27,.28)] active:scale-[.99] disabled:opacity-70"
          >
            <span aria-hidden className="absolute inset-0 -translate-x-full bg-[linear-gradient(110deg,transparent_30%,rgba(255,255,255,.18)_50%,transparent_70%)] transition-transform duration-700 group-hover:translate-x-full" />
            {formState.isSubmitting ? <Spinner /> : null}
            {formState.isSubmitting ? 'Signing in…' : 'Sign in'}
            {!formState.isSubmitting && <Icon name="nav" size={15} className="transition-transform group-hover:translate-x-0.5" />}
          </button>
        </form>

        <p className="text-center text-13 text-ink-3">
          New here? Your administrator sends an invite — open the link in that email to set your password.
        </p>

        {!!personas.data?.personas.length && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 text-12 text-ink-4">
              <span className="h-px flex-1 bg-line" />
              Explore a demo account
              <span className="h-px flex-1 bg-line" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {personas.data.personas.map((p, i) => (
                <button
                  key={p.key}
                  type="button"
                  disabled={!p.available || persona.isPending}
                  onClick={() => persona.mutate(p.key)}
                  className="group flex animate-rise items-center gap-2.5 rounded-10 border border-card bg-white px-3 py-2.5 text-left transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-control-hover hover:shadow-[0_6px_18px_rgba(23,24,27,.08)] disabled:opacity-50"
                  style={{ animationDelay: `${0.15 + i * 0.05}s` }}
                >
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-8 text-11 font-semibold text-white" style={{ background: PERSONA_TONE[p.key] ?? '#17181B' }}>
                    {persona.isPending && persona.variables === p.key ? <Spinner size={13} /> : p.label.split(' ').map((w) => w[0]).join('').slice(0, 2)}
                  </span>
                  <span className="flex min-w-0 flex-col leading-tight">
                    <span className="truncate text-13 font-medium">{p.label}</span>
                    <span className="truncate text-115 text-ink-3">{p.hint.split(' · ')[0]}</span>
                  </span>
                </button>
              ))}
            </div>
            <span className="text-center text-115 text-ink-4">Development only · every demo account also signs in with the demo password</span>
          </div>
        )}
      </div>
    </AuthShell>
  );
}

function LabeledInput({ label, error, icon, hint, right, children }: { label: string; error?: string; icon: 'mail' | 'lock'; hint?: ReactNode; right?: ReactNode; children: (id: string, cls: string) => ReactNode }) {
  const id = `f-${label.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-13 font-medium text-[#2B2D31]">
          {label}
        </label>
        {hint}
      </div>
      <div
        className={cx(
          'flex h-11 items-center gap-2 rounded-10 border bg-white pl-3 pr-1.5 transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-focus-soft',
          error ? 'border-danger' : 'border-control hover:border-control-hover',
        )}
      >
        <Icon name={icon} size={16} className="text-ink-4" />
        {children(id, 'h-full min-w-0 flex-1 border-none bg-transparent text-14 outline-none placeholder:text-ink-5')}
        {right}
      </div>
      {error && <span className="text-12 text-danger">{error}</span>}
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  );
}
