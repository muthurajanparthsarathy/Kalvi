'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Button, Checkbox, CreatedStamp, Dialog, Input, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useTerm } from '@/lib/session';
import { fmtDay, semesterProblem, spanLabel, termOf, type Structure } from '@/lib/structure';

type Row = {
  b: Structure['batches'][number];
  degree: Structure['degrees'][number];
  /** The semester to enable — the one after the batch's current one (Sem 1 for a batch not started yet). */
  n: number;
  saved: { startsOn: string; endsOn: string } | null;
  prev: { endsOn: string } | null;
  after: { startsOn: string } | null;
};

/**
 * The start of a term: enable the next semester for many batches at once (each whole batch), with one set of dates
 * that you pick. Batches whose next semester is already enabled are listed but left out unless ticked; each ticked
 * batch is checked against its own enabled neighbours. (Dates for only some departments: open the semester.)
 */
export function EnableNextDialog({
  s,
  degreeId,
  canBatch,
  onClose,
}: {
  s: Structure;
  degreeId?: string;
  /** Whole-batch dates (the degree's level). */ canBatch: (b: Structure['batches'][number]) => boolean;
  onClose: () => void;
}) {
  const t = useTerm();
  const qc = useQueryClient();
  const toast = useToast();
  const sem = t('label.semester');

  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const degree of s.degrees) {
      const total = degree.durationYears * 2;
      for (const b of s.batches.filter((x) => x.degreeId === degree.id && x.status !== 'GRADUATED' && canBatch(x)).sort((x, y) => y.admissionYear - x.admissionYear)) {
        const n = b.status === 'ACTIVE' ? b.semester + 1 : 1;
        if (n > total) continue;
        out.push({ b, degree, n, saved: termOf(s, b, n), prev: n > 1 ? termOf(s, b, n - 1) : null, after: n < total ? termOf(s, b, n + 1) : null });
      }
    }
    return out;
  }, [s]);

  // Start with this degree's running batches whose next semester isn't enabled yet; the dates are always picked.
  // Nothing ticked for you: the batches are picked, like the dates.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [v, setV] = useState({ startsOn: '', endsOn: '' });

  const datesOk = !!v.startsOn && !!v.endsOn && v.endsOn > v.startsOn;
  const problemOf = (r: Row) => (datesOk ? semesterProblem(r.n, v, r.prev, r.after) : null);
  const chosen = rows.filter((r) => picked.has(r.b.id));
  const bad = chosen.filter((r) => problemOf(r));
  const flip = (id: string, on: boolean) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const save = useMutation({
    mutationFn: () => api.put<{ saved: number }>('/structure/semesters', { items: chosen.map((r) => ({ batchId: r.b.id, semester: r.n, startsOn: v.startsOn, endsOn: v.endsOn })) }),
    onSuccess: (r) => {
      toast({
        message: `${sem} enabled for ${r.saved} ${r.saved === 1 ? t('label.batch', { lower: true }) : t('label.batch', { plural: true, lower: true })} · ${fmtDay(v.startsOn)} – ${fmtDay(v.endsOn)}`,
      });
      void qc.invalidateQueries({ queryKey: ['structure'] });
      onClose();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  const degrees = s.degrees.filter((d) => rows.some((r) => r.degree.id === d.id));
  return (
    <Dialog
      open
      onClose={onClose}
      width={640}
      title={`Enable the next ${sem.toLowerCase()}`}
      description={`Start a term in one go: pick the ${t('label.batch', { plural: true, lower: true })} and give their next ${sem.toLowerCase()} its dates.`}
      stamp={<CreatedStamp live />}
      footer={
        <>
          <span className="mr-auto text-12 text-ink-3">
            {bad.length ? (
              <span className="font-medium text-danger">
                {bad.length} {bad.length === 1 ? 'needs' : 'need'} other dates
              </span>
            ) : !datesOk ? (
              'Pick the start and end dates'
            ) : (
              `${chosen.length} selected`
            )}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!chosen.length || !datesOk || bad.length > 0} loading={save.isPending} onClick={() => save.mutate()}>
            Enable for {chosen.length} {chosen.length === 1 ? t('label.batch', { lower: true }) : t('label.batch', { plural: true, lower: true })}
          </Button>
        </>
      }
    >
      {!rows.length ? (
        <p className="text-13 text-ink-3">
          Every running {t('label.batch', { lower: true })} is in its last {sem.toLowerCase()} — nothing to enable.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {/* ① The dates */}
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-12 font-medium text-ink-3">
              Starts
              <Input type="date" data-autofocus value={v.startsOn} onChange={(e) => setV({ ...v, startsOn: e.target.value })} className="h-9! w-[164px]! text-13!" aria-label="Starts" />
            </label>
            <span className="pb-2 text-13 text-ink-5" aria-hidden="true">
              →
            </span>
            <label className="flex flex-col gap-1 text-12 font-medium text-ink-3">
              Ends
              <Input
                type="date"
                value={v.endsOn}
                min={v.startsOn || undefined}
                onChange={(e) => setV({ ...v, endsOn: e.target.value })}
                className="h-9! w-[164px]! text-13!"
                aria-label="Ends"
                invalid={!!v.startsOn && !!v.endsOn && v.endsOn <= v.startsOn}
              />
            </label>
            {datesOk && <span className="num pb-2.5 text-12 text-ink-3">{spanLabel(v.startsOn, v.endsOn)}</span>}
          </div>

          {/* ② The batches */}
          <div className="flex max-h-[calc(44*var(--vh))] flex-col overflow-y-auto rounded-10 border border-hairline">
            {degrees.map((d) => {
              const mine = rows.filter((r) => r.degree.id === d.id);
              const all = mine.every((r) => picked.has(r.b.id));
              const some = mine.some((r) => picked.has(r.b.id));
              return (
                <div key={d.id} className="border-t border-line-soft first:border-t-0">
                  <div className="sticky top-0 z-[1] flex items-center gap-2.5 bg-subtle px-3 py-2">
                    <Checkbox checked={all} indeterminate={some && !all} label={`All ${d.shortName}`} onChange={(on) => mine.forEach((r) => flip(r.b.id, on))} />
                    <span className="text-12 font-medium text-group">{d.shortName}</span>
                  </div>
                  <ul>
                    {mine.map((r) => {
                      const on = picked.has(r.b.id);
                      const p = on ? problemOf(r) : null;
                      return (
                        <li key={r.b.id} className={cx('flex items-start gap-2.5 border-t border-line-soft px-3 py-2.5 transition-colors', on && !p && 'bg-accent-row/60', p && 'bg-danger-wash/60')}>
                          <Checkbox checked={on} label={`${d.shortName} ${r.b.label}`} onChange={(x) => flip(r.b.id, x)} className="mt-0.5" />
                          <button type="button" onClick={() => flip(r.b.id, !on)} className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
                            <span className="flex flex-wrap items-baseline gap-x-2">
                              <span className="num text-13 font-semibold text-ink">{r.b.label}</span>
                              <span className="num text-12 text-ink-3">
                                {r.b.status === 'ACTIVE' ? `${sem} ${r.b.semester} now → ` : 'Not started → '}
                                <span className="font-medium text-ink-2">
                                  {sem} {r.n}
                                </span>
                              </span>
                            </span>
                            {p ? (
                              <span className="flex items-start gap-1 text-12 font-medium text-danger">
                                <Icon name="warn" size={12} className="mt-px shrink-0" />
                                {p}
                              </span>
                            ) : (
                              <span className="num text-12 text-ink-4">
                                {r.saved
                                  ? `Already enabled · ${fmtDay(r.saved.startsOn)} – ${fmtDay(r.saved.endsOn)}${on ? ' — will change' : ''}`
                                  : r.prev
                                    ? `Not enabled · ${sem} ${r.n - 1} ends ${fmtDay(r.prev.endsOn)}`
                                    : 'Not enabled'}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Dialog>
  );
}
