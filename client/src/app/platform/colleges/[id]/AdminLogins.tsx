'use client';

/**
 * A college's Admin login tab: the College Admin and any backup admins — designation, where the login stands
 * (Active · Never signed in · Invited · Invite expired …), last sign-in — and what can be done about it:
 *   Reset password      → a new temporary password, made by the server and shown here once (with Copy login details);
 *                          they choose their own at the next sign-in, and their other devices sign out.
 *   Copy login details  → the sign-in page and email (and the password, right after a reset).
 *   Resend invite       → only for an admin with no password yet (invited by email).
 *   Add backup admin    → another College Admin with a temporary password, so the college is never locked out.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button, Dialog, Field, Input, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmt } from '@/lib/format';
import { ADMIN_STATE_LABEL, type AdminLogin, type CollegeDetail } from '@/lib/platform';

type Issued = { name: string; email: string; password: string; what: 'reset' | 'added' };

export function AdminLogins({ c }: { c: CollegeDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [issued, setIssued] = useState<Issued | null>(null);
  const [adding, setAdding] = useState(false);
  const [origin, setOrigin] = useState('');
  useEffect(() => setOrigin(window.location.origin), []);
  const signIn = `${origin}/sign-in`;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['platform'] });
  const fail = (e: Error) => toast({ message: e.message, tone: 'error' });

  const copy = (who: { name: string; email: string }, password?: string) =>
    void navigator.clipboard.writeText([c.name, `Sign in: ${signIn}`, `Name: ${who.name}`, `Email: ${who.email}`, ...(password ? [`Temporary password: ${password}`, 'You choose your own password at the first sign-in.'] : [])].join('\n')).then(() => toast({ message: 'Login details copied' }));

  const reset = useMutation({
    mutationFn: (a: AdminLogin) => api.post<Omit<Issued, 'what'>>(`/platform/colleges/${c.id}/admin/reset-password`, { userId: a.id }),
    onSuccess: (r) => {
      setIssued({ ...r, what: 'reset' });
      refresh();
    },
    onError: fail,
  });
  const resend = useMutation({
    mutationFn: () => api.post(`/platform/colleges/${c.id}/resend-invite`),
    onSuccess: () => {
      toast({ message: 'Admin invite sent again' });
      refresh();
    },
    onError: fail,
  });
  const askReset = async (a: AdminLogin) => {
    const ok = await confirm({
      title: `Reset ${a.name}’s password?`,
      body: 'A new temporary password is made and shown to you once. They choose their own at the next sign-in, and any device they’re signed in on signs out.',
      action: 'Reset password',
      tone: 'primary',
      icon: 'lock',
    });
    if (ok) reset.mutate(a);
  };

  const row = (a: AdminLogin) => (
    <div key={a.id} className="flex flex-col gap-2 border-b border-line-soft py-3 last:border-b-0">
      <dl className="grid grid-cols-[130px_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-13 max-[600px]:grid-cols-1">
        <dt className="text-ink-3">Name</dt>
        <dd className="font-medium">{a.name}</dd>
        <dt className="text-ink-3">Designation</dt>
        <dd>{a.designation || '—'}</dd>
        <dt className="text-ink-3">Email</dt>
        <dd className="truncate">{a.email}</dd>
        <dt className="text-ink-3">Status</dt>
        <dd>
          {ADMIN_STATE_LABEL[a.state]}
          {a.temporaryPassword && a.hasPassword && <span className="text-ink-3"> · temporary password</span>}
        </dd>
        <dt className="text-ink-3">Last sign-in</dt>
        <dd className="num">{a.lastSignIn ? fmt.dayTime(a.lastSignIn) : 'Never signed in'}</dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        {a.hasPassword && (
          <Button size="sm" icon="lock" loading={reset.isPending && reset.variables?.id === a.id} onClick={() => void askReset(a)}>
            Reset password
          </Button>
        )}
        <Button size="sm" icon="copy" onClick={() => copy(a)}>
          Copy login details
        </Button>
        {a.canResendInvite && a === c.admin && (
          <Button size="sm" icon="mail" loading={resend.isPending} onClick={() => resend.mutate()}>
            Resend invite
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <section className="flex flex-col rounded-12 border border-card bg-white px-5 py-4">
        <div className="flex items-center justify-between gap-3 pb-1">
          <h2 className="text-14 font-semibold">College Admin</h2>
          <Button size="sm" icon="plus" onClick={() => setAdding(true)}>
            Add backup admin
          </Button>
        </div>
        {c.admin ? row(c.admin) : <p className="py-3 text-13 text-ink-3">No College Admin yet</p>}
      </section>
      {c.backupAdmins.length > 0 && (
        <section className="flex flex-col rounded-12 border border-card bg-white px-5 py-4">
          <h2 className="pb-1 text-14 font-semibold">Backup admins</h2>
          {c.backupAdmins.map(row)}
        </section>
      )}

      {issued && (
        <Dialog
          open
          onClose={() => setIssued(null)}
          title={issued.what === 'reset' ? 'New temporary password' : 'Backup admin added'}
          description="Shown only now — copy it before you close this. They choose their own password at the first sign-in."
          width={480}
          footer={
            <>
              <Button onClick={() => setIssued(null)}>Done</Button>
              <Button variant="primary" icon="copy" onClick={() => copy(issued, issued.password)}>
                Copy login details
              </Button>
            </>
          }
        >
          <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-10 border border-card bg-subtle p-3 text-13">
            <dt className="text-ink-3">Sign-in page</dt>
            <dd className="mono truncate">{signIn}</dd>
            <dt className="text-ink-3">Email</dt>
            <dd className="mono truncate">{issued.email}</dd>
            <dt className="text-ink-3">Password</dt>
            <dd className="mono font-semibold">{issued.password}</dd>
          </dl>
        </Dialog>
      )}

      {adding && (
        <AddBackup
          collegeId={c.id}
          domain={c.emailDomain}
          onClose={() => setAdding(false)}
          onAdded={(r) => {
            setAdding(false);
            setIssued({ ...r, what: 'added' });
            refresh();
          }}
        />
      )}
    </>
  );
}

function AddBackup({ collegeId, domain, onClose, onAdded }: { collegeId: string; domain: string | null; onClose: () => void; onAdded: (r: Omit<Issued, 'what'>) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [err, setErr] = useState<{ name?: string; email?: string; form?: string }>({});
  const add = useMutation({
    mutationFn: () => api.post<Omit<Issued, 'what'>>(`/platform/colleges/${collegeId}/admins`, { name: name.trim(), email: email.trim(), title: title.trim() || undefined }),
    onSuccess: onAdded,
    onError: (e: Error) => {
      const f = e instanceof ApiError ? e.fieldErrors : {};
      setErr({ name: f.name, email: f.email ?? (e instanceof ApiError && e.status === 409 ? e.message : undefined), form: !f.name && !f.email && !(e instanceof ApiError && e.status === 409) ? e.message : undefined });
    },
  });
  const submit = () => {
    const v: typeof err = {};
    if (name.trim().length < 2) v.name = 'Enter their name';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) v.email = 'Enter a valid email';
    setErr(v);
    if (!Object.keys(v).length) add.mutate();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add backup admin"
      description="Another College Admin, so the college is never locked out. A temporary password is made for them."
      width={480}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={add.isPending} onClick={submit}>
            Add backup admin
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Full name" required error={err.name}>
          {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} value={name} onChange={(e) => setName(e.target.value)} data-autofocus />}
        </Field>
        <Field label="Designation" optional>
          {(fid) => <Input id={fid} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Vice Principal" />}
        </Field>
        <Field label="Login email" required error={err.email}>
          {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={domain ? `name@${domain}` : 'name@college.edu.in'} />}
        </Field>
        {err.form && <span className="text-12 text-danger">{err.form}</span>}
      </div>
    </Dialog>
  );
}
