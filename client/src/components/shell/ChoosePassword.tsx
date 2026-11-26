'use client';

/**
 * First sign-in with a temporary password (set by the Super Admin when the college was onboarded): before anything
 * else, the person chooses their own. Nothing else of the app shows until they do.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, CollegeMark, Field, Input } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { Icon } from '@/lib/icons';
import { ME_KEY, type Me } from '@/lib/session';

export function ChoosePassword({ me }: { me: Me }) {
  const qc = useQueryClient();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [err, setErr] = useState<{ current?: string; next?: string; again?: string; form?: string }>({});
  const save = useMutation({
    mutationFn: () => api.post('/me/password', { current, next }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ME_KEY }),
    onError: (e: Error) => {
      const f = e instanceof ApiError ? e.fieldErrors : {};
      setErr({ current: f.current, next: f.next, form: !f.current && !f.next ? e.message : undefined });
    },
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const v: typeof err = {};
    if (!current) v.current = 'Enter the temporary password you signed in with';
    if (next.length < 8) v.next = 'At least 8 characters';
    else if (next === current) v.next = 'Choose a new password, not the temporary one';
    if (again !== next) v.again = 'The two don’t match';
    setErr(v);
    if (!Object.keys(v).length) save.mutate();
  };
  const c = me.college;
  return (
    <div className="flex min-h-[var(--app-h)] items-center justify-center bg-shell p-4">
      <form onSubmit={submit} noValidate className="flex w-full max-w-[420px] flex-col gap-4 rounded-16 border border-card bg-white p-7 shadow-[0_24px_60px_-40px_rgba(23,24,27,.5)]">
        <div className="flex items-center gap-3">
          {c && <CollegeMark initials={c.initials} color={c.brandColor} size={36} />}
          <span className="flex min-w-0 flex-col">
            <b className="truncate text-15 font-semibold">{c?.name ?? 'Kalvi'}</b>
            <span className="truncate text-12 text-ink-3">{me.user.email}</span>
          </span>
        </div>
        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-2 text-18 font-semibold">
            <Icon name="lock" size={16} />
            Choose your own password
          </h1>
          <p className="text-13 text-ink-3">You signed in with a temporary password. Set one only you know — you’ll use it from now on.</p>
        </div>
        {err.form && <p className="rounded-8 bg-danger-wash px-3 py-2 text-13 text-danger">{err.form}</p>}
        <Field label="Temporary password" error={err.current}>
          {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />}
        </Field>
        <Field label="New password" error={err.next} help="At least 8 characters">
          {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
        <Field label="New password again" error={err.again}>
          {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />}
        </Field>
        <Button type="submit" variant="primary" icon="check" loading={save.isPending}>
          Save and continue
        </Button>
      </form>
    </div>
  );
}
