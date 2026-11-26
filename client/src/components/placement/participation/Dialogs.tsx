'use client';

/**
 * Participation dialogs: change a decision on a student's behalf, open registration for chosen students (from → until),
 * and the season settings (eligible batches, opt-in window, reminders).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, CreatedStamp, Dialog, Drawer, Field, Input, Notice, SkeletonLines, Textarea, Toggle, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { REASONS, type PStatus, type Reason } from '@/lib/placement';
import { useMe, useTerm } from '@/lib/session';
import type { Detail } from './model';

/** Staff change a student's decision on their behalf — a note is required; the student is told. */
export function ChangeDialog({ open, onClose, userId, name, status }: { open: boolean; onClose: () => void; userId: string; name: string; status: PStatus }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [to, setTo] = useState<'INTERESTED' | 'NOT_INTERESTED'>('NOT_INTERESTED');
  const [reason, setReason] = useState<Reason>('HIGHER_STUDIES');
  const [note, setNote] = useState('');
  useEffect(() => {
    if (open) {
      setTo(status === 'NOT_INTERESTED' ? 'INTERESTED' : 'NOT_INTERESTED');
      setNote('');
    }
  }, [open, status]);
  const m = useMutation({
    mutationFn: () => api.post<Detail>(`/placement/participation/${userId}/change`, { to, reason: to === 'NOT_INTERESTED' ? reason : undefined, note }),
    onSuccess: (r) => {
      qc.setQueryData(['placement', 'detail', userId], r);
      void qc.invalidateQueries({ queryKey: ['placement'] });
      void qc.invalidateQueries({ queryKey: ['people'] });
      toast({ message: `${r.name} is now ${r.label} — recorded as staff on behalf` });
      onClose();
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' }),
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Change preference for ${name}`}
      description="Recorded as “Staff on behalf” with your name. The student is notified."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={note.trim().length < 5} loading={m.isPending} onClick={() => m.mutate()}>
            Save change
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="New decision" className="flex gap-2">
        {(['INTERESTED', 'NOT_INTERESTED'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={to === k}
            onClick={() => setTo(k)}
            className={cx('flex h-10 flex-1 items-center gap-2.5 rounded-9 border bg-white px-3 text-135', to === k ? 'border-ink shadow-[inset_0_0_0_1px_#17181B]' : 'border-control')}
          >
            <span className={cx('inline-flex h-4 w-4 items-center justify-center rounded-full border-[1.5px]', to === k ? 'border-ink' : 'border-check')}>{to === k && <span className="h-2 w-2 rounded-full bg-ink" />}</span>
            {k === 'INTERESTED' ? 'Interested' : 'Not interested'}
          </button>
        ))}
      </div>
      {to === 'NOT_INTERESTED' && (
        <div className="flex flex-col gap-1.5">
          <span className="text-125 font-medium">Reason</span>
          <div className="flex flex-wrap gap-1.5">
            {REASONS.map(([k, l]) => (
              <button key={k} type="button" aria-pressed={reason === k} onClick={() => setReason(k)} className={cx('h-[30px] rounded-7 border px-2.5 text-125', reason === k ? 'border-ink bg-ink text-white' : 'border-control bg-white')}>
                {l}
              </button>
            ))}
          </div>
        </div>
      )}
      <Field label="Note" required help="Required — saved in the preference history and audit log.">
        {(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Student confirmed by phone on 1 Oct" className="min-h-[70px]" />}
      </Field>
    </Dialog>
  );
}

const pad2 = (n: number) => String(n).padStart(2, '0');
/** A Date as the value of <input type="datetime-local"> (browser local time). */
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

/** Open registration for selected students: from → until (date and time). Students are told by inbox and email. */
export function WindowDialog({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { data: me } = useMe();
  const now = useMemo(() => new Date(me?.now ?? Date.now()), [me?.now]);
  const at = (days: number) => {
    const x = new Date(now.getTime() + days * 86_400_000);
    x.setHours(18, 0, 0, 0);
    return toLocalInput(x);
  };
  const [opens, setOpens] = useState(toLocalInput(now));
  const [closes, setCloses] = useState(at(3));
  const [tell, setTell] = useState(true);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => api.post<{ updated: number; skipped: string[] }>('/placement/participation/window', { action: 'open', ids, opensAt: new Date(opens).toISOString(), closesAt: new Date(closes).toISOString(), notify: tell }),
    onSuccess: (r) => {
      toast({ message: `Registration opened for ${r.updated} student${r.updated === 1 ? '' : 's'}${r.skipped.length ? ` · ${r.skipped.length} skipped (${r.skipped[0]})` : ''}`, tone: !r.updated && r.skipped.length ? 'error' : undefined });
      void qc.invalidateQueries({ queryKey: ['placement'] });
      onDone();
      onClose();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError) setErrs(e.fieldErrors);
      toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' });
    },
  });
  const valid = !!opens && !!closes && new Date(closes).getTime() > Math.max(new Date(opens).getTime(), now.getTime());
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title={`Open registration for ${ids.length === 1 ? 'this student' : `${ids.length} students`}`}
      description="They can start, edit and upload their placement registration only between these times. Outside it, it’s read-only."
      footer={
        <>
          <label className="mr-auto flex cursor-pointer items-center gap-2 text-13">
            <Checkbox label="Tell the students" checked={tell} onChange={setTell} />
            Tell them (inbox + email)
          </label>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!valid} loading={m.isPending} onClick={() => m.mutate()}>
            Open registration
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-3 max-[520px]:grid-cols-1">
        <Field label="Opens" required error={errs.opensAt}>
          {(id) => <Input id={id} type="datetime-local" value={opens} onChange={(e) => setOpens(e.target.value)} />}
        </Field>
        <Field label="Closes" required error={errs.closesAt}>
          {(id) => <Input id={id} type="datetime-local" value={closes} min={opens} onChange={(e) => setCloses(e.target.value)} />}
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-12 text-ink-3">Close after</span>
        {[
          ['1 day', 1],
          ['3 days', 3],
          ['1 week', 7],
          ['2 weeks', 14],
        ].map(([l, n]) => (
          <button key={l as string} type="button" onClick={() => (setOpens(toLocalInput(now)), setCloses(at(n as number)))} className={cx('h-7 rounded-full border px-2.5 text-12', closes === at(n as number) ? 'border-ink bg-ink text-white' : 'border-control bg-white hover:border-check')}>
            {l}
          </button>
        ))}
      </div>
      {!valid && opens && closes && <Notice tone="warn">The closing time must be after the opening time and in the future.</Notice>}
      <p className="text-12 text-ink-3">Students who said they’re not interested are skipped. A student whose registration staff reject gets it reopened automatically for 3 days to correct it.</p>
    </Dialog>
  );
}

type SeasonResp = {
  season: { id: string; name: string; eligibleBatchIds: string[]; windowOpensAt: string; windowClosesAt: string; reminderDays: number[]; reminderBeforeClose: number; status: string } | null;
  batches: Array<{ id: string; label: string; degree: string; finalYear: boolean; students: number }>;
  invited?: number;
};

export function SeasonDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTerm();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['placement', 'season'], queryFn: () => api.get<SeasonResp>('/placement/season'), enabled: open });
  const [v, setV] = useState({ name: '', batchIds: [] as string[], opens: '', closes: '', r1: '3', r2: '7', before: '2', open: true });
  useEffect(() => {
    if (!q.data) return;
    const s = q.data.season;
    const finals = q.data.batches.filter((b) => b.finalYear).map((b) => b.id);
    setV({
      name: s?.name ?? '2026–27',
      batchIds: s?.eligibleBatchIds ?? finals,
      opens: (s?.windowOpensAt ?? new Date().toISOString()).slice(0, 10),
      closes: (s?.windowClosesAt ?? new Date(Date.now() + 45 * 86400000).toISOString()).slice(0, 10),
      r1: String(s?.reminderDays[0] ?? 3),
      r2: String(s?.reminderDays[1] ?? 7),
      before: String(s?.reminderBeforeClose ?? 2),
      open: !s || s.status === 'ACTIVE',
    });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      api.put<SeasonResp>('/placement/season', {
        name: v.name,
        eligibleBatchIds: v.batchIds,
        windowOpensAt: `${v.opens}T09:00:00+05:30`,
        windowClosesAt: `${v.closes}T23:59:00+05:30`,
        reminderDays: [Number(v.r1), Number(v.r2)].filter(Boolean),
        reminderBeforeClose: Number(v.before),
        open: v.open,
      }),
    onSuccess: (r) => {
      toast({ message: r.invited ? `Season saved — ${r.invited} invitation${r.invited === 1 ? '' : 's'} sent` : 'Season saved' });
      void qc.invalidateQueries({ queryKey: ['placement'] });
      void qc.invalidateQueries({ queryKey: ['setup'] });
      onClose();
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' }),
  });
  const selectedStudents = q.data?.batches.filter((b) => v.batchIds.includes(b.id)).reduce((a, b) => a + b.students, 0) ?? 0;
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Placement season"
      subtitle="Eligible batches, opt-in window and reminders"
      width={600}
      stamp={q.data?.season ? <CreatedStamp entity={{ type: 'placement_season', id: q.data.season.id }} /> : <CreatedStamp live />}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <span className="lbl ml-auto">{v.open ? `${fmt.int(selectedStudents)} ${t('label.student', { plural: true, lower: true })} eligible` : 'Saved as draft'}</span>
          <Button variant="primary" disabled={!v.batchIds.length} loading={save.isPending} onClick={() => save.mutate()}>
            {v.open ? 'Save & invite eligible' : 'Save draft'}
          </Button>
        </>
      }
    >
      <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
        {!q.data ? (
          <SkeletonLines rows={8} />
        ) : (
          <>
            <Field label="Season">{(id) => <Input id={id} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} className="max-w-[160px]" />}</Field>
            <div className="flex flex-col gap-1.5">
              <span className="text-125 font-medium">Eligible {t('label.batch', { plural: true, lower: true })}</span>
              <div className="flex flex-col rounded-10 border border-hairline">
                {q.data.batches.map((b) => (
                  <label key={b.id} className="flex cursor-pointer items-center gap-3 border-b border-line-soft px-3.5 py-2.5 text-13 last:border-b-0">
                    <Checkbox label={`${b.degree} ${b.label}`} checked={v.batchIds.includes(b.id)} onChange={(on) => setV({ ...v, batchIds: on ? [...v.batchIds, b.id] : v.batchIds.filter((x) => x !== b.id) })} />
                    <span className="flex-1">
                      {b.degree} · <span className="mono">{b.label}</span>
                    </span>
                    {b.finalYear && <span className="text-12 text-accent">Final year</span>}
                    <span className="num text-ink-3">{fmt.int(b.students)}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Window opens">{(id) => <Input id={id} type="date" value={v.opens} onChange={(e) => setV({ ...v, opens: e.target.value })} />}</Field>
              <Field label="Window closes">{(id) => <Input id={id} type="date" value={v.closes} onChange={(e) => setV({ ...v, closes: e.target.value })} />}</Field>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <Field label="1st reminder" help="days after invite">{(id) => <Input id={id} inputMode="numeric" value={v.r1} onChange={(e) => setV({ ...v, r1: e.target.value.replace(/\D/g, '') })} />}</Field>
              <Field label="2nd reminder" help="days after invite">{(id) => <Input id={id} inputMode="numeric" value={v.r2} onChange={(e) => setV({ ...v, r2: e.target.value.replace(/\D/g, '') })} />}</Field>
              <Field label="Last reminder" help="days before close">{(id) => <Input id={id} inputMode="numeric" value={v.before} onChange={(e) => setV({ ...v, before: e.target.value.replace(/\D/g, '') })} />}</Field>
            </div>
            <div className="flex items-center gap-3 rounded-10 border border-hairline p-3.5">
              <div className="flex flex-1 flex-col">
                <b className="font-medium">Open the season</b>
                <span className="text-12 text-ink-3">Eligible {t('label.student', { plural: true, lower: true })} without a decision get ONE participation email — Willing / Not willing. Nobody is emailed twice.</span>
              </div>
              <Toggle checked={v.open} onChange={(o) => setV({ ...v, open: o })} label="Open the season" />
            </div>
            <Notice tone="info">After the window closes, students can still ask to change — it becomes a request you approve.</Notice>
          </>
        )}
      </div>
    </Drawer>
  );
}
