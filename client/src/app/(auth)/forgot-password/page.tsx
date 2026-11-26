'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, Notice } from '@/components/ui';
import { AuthField, AuthShell } from '@/components/auth/AuthShell';
import { api, ApiError } from '@/lib/api';

const schema = z.object({ email: z.string().trim().min(1, 'Enter your email').email('Enter a valid email') });

export default function ForgotPassword() {
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  const submit = form.handleSubmit(async ({ email }) => {
    setError(null);
    try {
      await api.post('/auth/request-password-reset', { email, redirectTo: `${window.location.origin}/reset-password` });
      setSent(email);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send the link');
    }
  });
  return (
    <AuthShell>
      <div className="flex flex-col gap-5">
        {sent ? (
          <>
            <h1 className="text-[26px] font-semibold leading-8 tracking-[-.02em]">Check your email</h1>
            <p className="text-ink-3">
              If <b className="font-medium text-ink">{sent}</b> has a Kalvi account, a reset link is on its way. It works for one hour.
            </p>
            <p className="text-13 text-ink-3">
              Didn’t get it?{' '}
              <button type="button" onClick={() => setSent(null)} className="font-medium text-accent hover:underline">
                Send again
              </button>
            </p>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <h1 className="text-[28px] font-semibold leading-[34px] tracking-[-.02em]">Reset your password</h1>
              <p className="text-ink-3">We’ll email you a single-use link.</p>
            </div>
            {error && <Notice tone="danger">{error}</Notice>}
            <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
              {/* The same email field and button as Sign in. */}
              <AuthField id="f-email" label="Email" icon="mail" error={form.formState.errors.email?.message}>
                {(cls) => <input id="f-email" type="email" autoComplete="email" autoFocus placeholder="you@college.edu.in" aria-invalid={!!form.formState.errors.email} className={cls} {...form.register('email')} />}
              </AuthField>
              <Button type="submit" variant="primary" size="lg" className="h-11 w-full rounded-10 text-14" loading={form.formState.isSubmitting}>
                Send reset link
              </Button>
            </form>
          </>
        )}
      </div>
      <p className="text-center text-125 text-ink-3">
        <Link href="/sign-in" className="font-medium text-accent">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}
