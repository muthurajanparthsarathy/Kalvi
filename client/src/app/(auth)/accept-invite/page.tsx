'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button, ButtonLink, Field, Input, Notice, SkeletonLines } from '@/components/ui';
import { AuthShell } from '@/components/auth/AuthShell';
import { api, ApiError } from '@/lib/api';
import { fmt } from '@/lib/format';

type Inspect = { state: 'valid' | 'expired' | 'used' | 'invalid'; expiresAt?: string; user?: { name: string; email: string } | null; college?: { name: string; brandColor: string } | null };

const schema = z
  .object({
    password: z.string().min(8, 'Use at least 8 characters').regex(/[A-Za-z]/, 'Include at least one letter').regex(/[0-9]/, 'Include at least one number'),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });

function AcceptInvite() {
  const params = useSearchParams();
  const token = params.get('token') ?? '';
  const router = useRouter();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const info = useQuery({ queryKey: ['invite', token], queryFn: () => api.get<Inspect>('/invites/inspect', { token }), enabled: token.length > 0, retry: false });
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await api.post<{ redirect: string }>('/invites/accept', { token, password: v.password });
      qc.clear();
      router.replace(r.redirect);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not accept the invite');
      if (e instanceof ApiError && e.status === 410) void info.refetch();
    }
  });

  const college = info.data?.college;
  const mark = college ? { initials: fmt.initials(college.name), color: college.brandColor } : undefined;

  return (
    <AuthShell mark={mark && college ? { ...mark, name: college.name } : undefined}>
      <div className="flex flex-col gap-5">
        {!token || info.isError || info.data?.state === 'invalid' ? (
          <>
            <h1 className="text-[26px] font-semibold leading-8 tracking-[-.02em]">This link isn’t valid</h1>
            <p className="text-ink-3">It may have been replaced by a newer invite. Ask your administrator to resend it.</p>
            <ButtonLink href="/sign-in" variant="primary" size="lg" className="w-full">
              Go to sign in
            </ButtonLink>
          </>
        ) : info.isLoading ? (
          <SkeletonLines rows={4} />
        ) : info.data?.state === 'expired' ? (
          <>
            <h1 className="text-[26px] font-semibold leading-8 tracking-[-.02em]">This invite has expired</h1>
            <p className="text-ink-3">Invites work for a limited time. Ask your administrator to resend it — the new link will arrive by email.</p>
          </>
        ) : info.data?.state === 'used' ? (
          <>
            <h1 className="text-[26px] font-semibold leading-8 tracking-[-.02em]">You’ve already set your password</h1>
            <p className="text-ink-3">This invite was used. Sign in with your email and password.</p>
            <ButtonLink href="/sign-in" variant="primary" size="lg" className="w-full">
              Sign in
            </ButtonLink>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <h1 className="text-[28px] font-semibold leading-[34px] tracking-[-.02em]">Welcome, {info.data?.user?.name.split(' ')[0]}</h1>
              <p className="text-ink-3">Set a password to activate your account. The link works until {fmt.date(info.data?.expiresAt)}.</p>
            </div>
            {error && <Notice tone="danger">{error}</Notice>}
            <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
              <Field label="Email">{(id) => <Input id={id} value={info.data?.user?.email ?? ''} readOnly className="h-11 rounded-10 bg-hover text-14 text-ink-2" />}</Field>
              <Field label="New password" help="At least 8 characters with a letter and a number" error={form.formState.errors.password?.message}>
                {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} type="password" autoComplete="new-password" autoFocus className="h-11 rounded-10 text-14" {...form.register('password')} />}
              </Field>
              <Field label="Confirm password" error={form.formState.errors.confirm?.message}>
                {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} type="password" autoComplete="new-password" className="h-11 rounded-10 text-14" {...form.register('confirm')} />}
              </Field>
              <Button type="submit" variant="primary" size="lg" className="w-full" loading={form.formState.isSubmitting}>
                Activate account
              </Button>
            </form>
          </>
        )}
      </div>
      <p className="text-center text-125 text-ink-3">
        Already active? <Link href="/sign-in" className="font-medium text-accent">Sign in</Link>
      </p>
    </AuthShell>
  );
}

export default function Page() {
  return (
    <Suspense>
      <AcceptInvite />
    </Suspense>
  );
}
