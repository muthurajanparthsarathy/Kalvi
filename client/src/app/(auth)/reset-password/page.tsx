'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import Link from 'next/link';
import { Button, ButtonLink, Notice } from '@/components/ui';
import { AuthField, AuthShell, EyeButton } from '@/components/auth/AuthShell';
import { api, ApiError } from '@/lib/api';

const schema = z
  .object({
    password: z.string().min(8, 'Use at least 8 characters').regex(/[A-Za-z]/, 'Include a letter').regex(/[0-9]/, 'Include a number'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });

function Reset() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const failed = params.get('error');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [show, setShow] = useState(false);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/auth/reset-password', { newPassword: v.password, token });
      setDone(true);
    } catch (e) {
      setError(e instanceof ApiError ? (e.code === 'INVALID_TOKEN' ? 'This reset link has expired or was already used. Request a new one.' : e.message) : 'Could not reset the password');
    }
  });
  return (
    <AuthShell>
      <div className="flex flex-col gap-5">
        {done ? (
          <>
            <h1 className="text-[26px] font-semibold leading-8 tracking-[-.02em]">Password updated</h1>
            <p className="text-ink-3">You’ve been signed out everywhere else. Sign in with your new password.</p>
            <ButtonLink href="/sign-in" variant="primary" size="lg" className="w-full">
              Sign in
            </ButtonLink>
          </>
        ) : !token || failed ? (
          <>
            <h1 className="text-[26px] font-semibold leading-8 tracking-[-.02em]">This reset link isn’t valid</h1>
            <p className="text-ink-3">Links work once and for one hour. Request a new one.</p>
            <ButtonLink href="/forgot-password" variant="primary" size="lg" className="w-full">
              Request a new link
            </ButtonLink>
            <p className="text-center text-125 text-ink-3">
              <Link href="/sign-in" className="font-medium text-accent">
                Back to sign in
              </Link>
            </p>
          </>
        ) : (
          <>
            <h1 className="text-[28px] font-semibold leading-[34px] tracking-[-.02em]">Choose a new password</h1>
            {error && <Notice tone="danger">{error}</Notice>}
            <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
              <AuthField id="f-new" label="New password" icon="lock" help="At least 8 characters with a letter and a number" error={form.formState.errors.password?.message} right={<EyeButton shown={show} onToggle={() => setShow((x) => !x)} />}>
                {(cls) => <input id="f-new" type={show ? 'text' : 'password'} autoComplete="new-password" autoFocus placeholder="••••••••" className={cls} {...form.register('password')} />}
              </AuthField>
              <AuthField id="f-confirm" label="Confirm password" icon="lock" error={form.formState.errors.confirm?.message}>
                {(cls) => <input id="f-confirm" type={show ? 'text' : 'password'} autoComplete="new-password" placeholder="••••••••" className={cls} {...form.register('confirm')} />}
              </AuthField>
              <Button type="submit" variant="primary" size="lg" className="h-11 w-full rounded-10 text-14" loading={form.formState.isSubmitting}>
                Update password
              </Button>
            </form>
            <p className="text-center text-125 text-ink-3">
              <Link href="/sign-in" className="font-medium text-accent">
                Back to sign in
              </Link>
            </p>
          </>
        )}
      </div>
    </AuthShell>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Reset />
    </Suspense>
  );
}
