'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Field, Input, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import type { Identity } from '@/lib/placementHub';
import { MY_PLACEMENT } from '@/components/placement/student';
import { ReadValue } from './fields';
import { HUB_KEY } from './hooks';
import styles from './register.module.css';

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

/** Alternate email — a field in Personal details. Required to submit; saves on its own (placement mail can go there too). */
export function AltEmailCard({ identity, disabled }: { identity: Identity; disabled?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(!identity.alternateEmail);
  const [v, setV] = useState(identity.alternateEmail);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.put<{ alternateEmail: string }>('/placement/me/alternate-email', { email: v.trim() }),
    onSuccess: () => {
      setEditing(false);
      setError(null);
      void qc.invalidateQueries({ queryKey: HUB_KEY });
      void qc.invalidateQueries({ queryKey: MY_PLACEMENT });
      toast({ message: 'Alternate email saved' });
    },
    onError: (e: Error) => setError(e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message),
  });
  const check = () => {
    if (!isEmail(v)) return setError('Enter a valid email');
    if (v.trim().toLowerCase() === identity.email.toLowerCase()) return setError('Use an email different from your college email');
    save.mutate();
  };
  if (!editing || disabled) {
    return (
      <div className={styles.altSaved} data-path="identity.alternateEmail">
        <ReadValue label="Alternate email" value={identity.alternateEmail} />
        {!disabled && (
          <button type="button" onClick={() => setEditing(true)} className={styles.linkBtn}>
            Change
          </button>
        )}
      </div>
    );
  }
  return (
    <div data-path="identity.alternateEmail">
      <Field label="Alternate email" required help="A personal email we can also reach you on — not your college email. You need it to submit." error={error}>
        {(id, describedBy, invalid) => (
          <div className={styles.altRow}>
            <Input id={id} aria-describedby={describedBy} invalid={invalid} type="email" inputMode="email" value={v} placeholder="name@gmail.com" onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && check()} />
            <Button variant="primary" loading={save.isPending} disabled={!v.trim()} onClick={check}>
              Save email
            </Button>
            {identity.alternateEmail && (
              <Button variant="ghost" onClick={() => (setV(identity.alternateEmail), setEditing(false), setError(null))}>
                Cancel
              </Button>
            )}
          </div>
        )}
      </Field>
    </div>
  );
}
