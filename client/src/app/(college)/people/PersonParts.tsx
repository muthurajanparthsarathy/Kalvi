'use client';

/**
 * Pieces of Institution → People that a module's People page (Hall booking → People, Placement → People) shares: the
 * person's details panel and the delete dialog. Inside <PeopleVia> their calls carry the module (lib/peopleVia).
 */
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Avatar, Button, CreatedStamp, Dialog, ErrorState, Field, Input, Inspector, InspectorSection, KV, Menu, MenuItem, ModuleGlyph, Notice, SkeletonLines, Status, Timeline, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { usePeopleVia, viaPath } from '@/lib/peopleVia';
import { STATUS_META, type PersonDetail, type PersonRow } from '@/lib/people';
import { useCan, useTerm } from '@/lib/session';
import { ACADEMIC_LINKS } from '@/lib/features';

export function PersonInspector({ id, onEdit }: { id: string; onEdit: (p: PersonDetail) => void }) {
  const t = useTerm();
  const can = useCan();
  const qc = useQueryClient();
  const toast = useToast();
  const via = usePeopleVia();
  const q = useQuery({ queryKey: ['people', 'one', id, via], queryFn: () => api.get<PersonDetail>(`/people/${id}`, via ? { via } : undefined) });
  const p = q.data;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['people'] });
  };
  const invite = useMutation({
    mutationFn: () => api.post<{ status: string }>(viaPath(`/people/${id}/invite`, via)),
    onSuccess: (r) => {
      toast({ message: r.status === 'BOUNCED' ? 'The invite bounced — check the email address' : `Invite sent to ${p?.email}`, tone: r.status === 'BOUNCED' ? 'error' : 'success' });
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const reset = useMutation({
    mutationFn: () => api.post(viaPath(`/people/${id}/reset-password`, via)),
    onSuccess: () => toast({ message: `Password reset link sent to ${p?.email}` }),
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const deactivate = useMutation({
    mutationFn: (reactivate: boolean) => api.post(viaPath(`/people/${id}/deactivate`, via), { reactivate }),
    onSuccess: (_r, reactivate) => {
      toast({ message: reactivate ? 'Account reactivated' : 'Account deactivated — they’re signed out everywhere', undo: reactivate ? undefined : () => deactivate.mutateAsync(true).then(() => undefined) });
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const placement = useMutation({
    mutationFn: (action: string) => api.post<{ updated: number }>('/placement/participation/bulk', { action, ids: [id] }),
    onSuccess: (_r, action) => {
      toast({ message: action === 'remind' ? 'Reminder sent' : 'Updated' });
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });

  return (
    <Inspector label="Person details" className="w-full! flex-1 border-l-0 max-[1100px]:flex!">
      {!p ? (
        <div className="p-5">{q.isError ? <ErrorState message={(q.error as Error).message} /> : <SkeletonLines rows={10} />}</div>
      ) : (
        <>
          <InspectorSection className="gap-3 pt-[18px]">
            <div className="flex items-start gap-3">
              <Avatar initials={fmt.initials(p.name)} src={p.image} size={40} tone="accent" />
              <div className="flex min-w-0 flex-1 flex-col leading-[1.3]">
                <b className="text-15 font-semibold">{p.name}</b>
                <span className="text-125 text-ink-3">
                  {p.rollNumber || p.employeeId ? <span className="mono">{p.rollNumber ?? p.employeeId}</span> : null}
                  {p.rollNumber || p.employeeId ? ' · ' : ''}
                  {p.kind === 'STUDENT' ? t('label.student') : p.designation ?? (p.kind === 'FACULTY' ? 'Faculty' : 'Staff')}
                </span>
                <CreatedStamp entity={{ type: 'user', id: p.id }} className="mt-1 max-w-full" />
              </div>
              {p.can.deactivate && (
                <Menu
                  align="right"
                  trigger={({ toggle }) => (
                    <Button size="icon" variant="ghost" aria-label="More actions" onClick={toggle}>
                      <Icon name="dots" size={14} />
                    </Button>
                  )}
                >
                  {(close) => (
                    <MenuItem
                      danger={p.status !== 'DISABLED'}
                      onClick={() => {
                        close();
                        deactivate.mutate(p.status === 'DISABLED');
                      }}
                    >
                      {p.status === 'DISABLED' ? 'Reactivate account' : 'Deactivate account'}
                    </MenuItem>
                  )}
                </Menu>
              )}
            </div>
            <div className="flex gap-2">
              {p.can.edit && (
                <Button size="sm" className="flex-1" onClick={() => onEdit(p)}>
                  Edit
                </Button>
              )}
              {p.can.resetPassword ? (
                <Button size="sm" className="flex-1" loading={reset.isPending} onClick={() => reset.mutate()}>
                  Reset password
                </Button>
              ) : p.can.invite ? (
                <Button size="sm" className="flex-1" loading={invite.isPending} onClick={() => invite.mutate()}>
                  {p.status === 'NOT_INVITED' ? 'Send invite' : 'Resend invite'}
                </Button>
              ) : null}
            </div>
          </InspectorSection>
          {p.academic.department && (
            <InspectorSection>
              <div className="flex justify-between">
                <span className="lbl">Academic mapping</span>
                {ACADEMIC_LINKS && (
                  <Link href="/structure" className="lbl text-accent!">
                    From structure
                  </Link>
                )}
              </div>
              <KV k="Programme">
                {p.academic.degree?.shortName} · {p.academic.department.name}
              </KV>
              {p.kind === 'STUDENT' && (
                <>
                  <KV k={`${t('label.section')} · ${t('label.batch', { lower: true })}`}>
                    {p.academic.section?.name ?? 'No section'} · <span className="mono">{p.academic.batch?.label}</span>
                  </KV>
                  <KV k={t('label.semester')}>{p.academic.semester ? `${p.academic.semester}${p.academic.finalYear ? ' · final year' : ''}` : '—'}</KV>
                  {p.academic.section?.advisor && <KV k="Class advisor">{p.academic.section.advisor}</KV>}
                </>
              )}
            </InspectorSection>
          )}
          <InspectorSection>
            <span className="lbl">Account</span>
            <KV k="Status">
              <Status color={STATUS_META[p.status].color}>{STATUS_META[p.status].label}</Status>
            </KV>
            <KV k="Email">
              <span className="block truncate">{p.email}</span>
            </KV>
            {p.mobile && (
              <KV k="Mobile">
                <span className="mono">{p.mobile}</span>
              </KV>
            )}
            <KV k="Role">{p.roles.map((r) => r.name).join(', ') || '—'}</KV>
          </InspectorSection>
          {p.kind !== 'STUDENT' && !!p.places?.length && (
            <InspectorSection className="gap-2">
              <span className="lbl">{ACADEMIC_LINKS ? 'Academic structure' : 'Places'}</span>
              <span className="text-12 text-ink-3">Only {p.places.length === 1 ? 'this place' : 'these places'}:</span>
              <ul className="flex flex-wrap gap-1.5">
                {p.places.map((x) => (
                  <li
                    key={x.label}
                    className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-12 font-medium ${x.access === 'VIEW' ? 'border-line bg-subtle text-ink-2' : 'border-accent-soft bg-accent-row/70 text-accent-ink'}`}
                  >
                    {x.label}
                    <span className="font-normal opacity-80">· {x.access === 'VIEW' ? 'View only' : 'Edit'}</span>
                  </li>
                ))}
              </ul>
              {ACADEMIC_LINKS && can('core.roles.view') && (
                <Link href={`/structure?viewAs=${p.id}`} className="self-start text-12 font-medium text-link hover:underline underline-offset-2">
                  See what they see →
                </Link>
              )}
            </InspectorSection>
          )}
          <InspectorSection last className="gap-3">
            <span className="lbl">Module participation</span>
            {p.participation.map((m) =>
              m.detail && m.detail.track.length ? (
                <div key={m.key} className="flex flex-col gap-2.5 rounded-10 border border-hairline p-3">
                  <div className="flex items-center gap-2.5 text-13">
                    <ModuleGlyph color={m.color} icon={m.icon} />
                    <span className="flex-grow">{m.name}</span>
                    <span className="text-125 font-medium">{m.detail.label}</span>
                  </div>
                  <Timeline items={m.detail.track.map((x) => ({ label: x.label, meta: x.meta, state: x.state }))} />
                  <div className="flex flex-wrap gap-1.5">
                    {m.detail.next && (
                      <Button size="sm" variant="primary" loading={placement.isPending} onClick={() => placement.mutate(m.detail!.next!.action)}>
                        {m.detail.next.label}
                      </Button>
                    )}
                    {m.detail.reviewHref && (
                      <Link href={m.detail.reviewHref} className="inline-flex h-7 items-center rounded-7 bg-ink px-2.5 text-125 font-medium text-white hover:bg-ink-hover">
                        {m.detail.reviewLabel ?? 'Review registration'}
                      </Link>
                    )}
                    {m.detail.historyHref && (
                      <Link href={m.detail.historyHref} className="inline-flex h-7 items-center rounded-7 border border-control bg-white px-2.5 text-125 font-medium hover:bg-hover">
                        History &amp; change on behalf
                      </Link>
                    )}
                  </div>
                </div>
              ) : (
                <div key={m.key} className="flex items-center gap-2.5 text-13">
                  <ModuleGlyph color={m.color} icon={m.icon} />
                  <span className="flex-grow">{m.name}</span>
                  <Status tone={m.access ? 'ok' : 'neutral'}>{!m.access ? 'Off' : m.detail?.label ?? 'Active'}</Status>
                </div>
              ),
            )}
            {p.notEnabled.length > 0 && <span className="text-12 text-ink-3">{p.notEnabled.slice(0, 3).join(', ')} appear here once they’re enabled.</span>}
          </InspectorSection>
        </>
      )}
    </Inspector>
  );
}

/** A delete that can still be undone (15 minutes). */
export type Deleted = { undoId: string; until: string; label: string };

/** Delete needs the person's name typed in, so it can't happen by accident. */
export function DeletePersonDialog({ person, onClose, onDeleted }: { person: Pick<PersonRow, 'id' | 'name' | 'code' | 'kind'> | null; onClose: () => void; onDeleted: (d: Deleted) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const via = usePeopleVia();
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setTyped('');
    setErr(null);
  }, [person?.id]);
  const match = !!person && typed.trim().toLowerCase() === person.name.trim().toLowerCase();
  const del = useMutation({
    mutationFn: () => api.post<{ ok: boolean; undoId?: string; until?: string }>(viaPath(`/people/${person!.id}/delete`, via), { confirm: typed }),
    onSuccess: (r) => {
      if (r.undoId && r.until) onDeleted({ undoId: r.undoId, until: r.until, label: person!.name });
      else toast({ message: `${person!.name} deleted` });
      void qc.invalidateQueries({ queryKey: ['people'] });
      void qc.invalidateQueries({ queryKey: ['structure'] });
      onClose();
    },
    onError: (e: Error) => setErr(e.message),
  });
  return (
    <Dialog
      open={!!person}
      onClose={onClose}
      width={460}
      title={`Delete ${person?.name ?? ''}?`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" icon="trash" disabled={!match} loading={del.isPending} onClick={() => del.mutate()}>
            Delete
          </Button>
        </>
      }
    >
      {err && <Notice tone="danger">{err}</Notice>}
      <div className="flex flex-col gap-1.5 rounded-10 border border-danger/25 bg-danger-wash px-3.5 py-3 text-13 text-ink-2">
        <b className="font-medium text-danger">Signed out and gone from every list at once.</b>
        <span>
          {person?.name} {person?.code ? `(${person.code}) ` : ''}loses sign-in right away; their email and {person?.kind === 'STUDENT' ? 'roll number' : 'employee ID'} become free to use again. You can undo it for 15 minutes — after that it’s final. The change is kept in the audit log.
        </span>
        <span className="text-125 text-ink-3">To keep them but stop sign-in, switch them to Inactive instead.</span>
      </div>
      <Field label={<>Type <b className="font-semibold text-ink">{person?.name}</b> to confirm</>}>
        {(id) => <Input id={id} data-autofocus value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && match && del.mutate()} placeholder={person?.name} autoComplete="off" />}
      </Field>
    </Dialog>
  );
}

/** Deleting several: who goes, what it means, and the count typed in — or make them inactive instead (that can be undone). */
export function BulkDeleteDialog({
  ids,
  known,
  onClose,
  onMakeInactive,
  inactivePending,
  onDone,
  onDeleted,
}: {
  ids: string[];
  known: Map<string, { name: string; code: string | null }>;
  onClose: () => void;
  /** Left out where the person can't make people inactive (a module's People page without Approve). */
  onMakeInactive?: () => void;
  inactivePending?: boolean;
  onDone: () => void;
  onDeleted: (d: Deleted) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const via = usePeopleVia();
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const n = ids.length;
  const match = typed.trim() === String(n);
  const people = ids.map((id) => ({ id, ...(known.get(id) ?? { name: 'Someone', code: null }) })).sort((a, b) => a.name.localeCompare(b.name));
  const SHOWN = 100;
  const del = useMutation({
    mutationFn: () => api.post<{ deleted: number; skipped: Array<{ name: string; why: string }>; undoId?: string; until?: string }>(viaPath('/people/bulk/delete', via), { ids, confirm: typed.trim() }),
    onSuccess: (r) => {
      const why = [...new Set(r.skipped.map((x) => x.why))].join(', ');
      if (r.undoId && r.until) onDeleted({ undoId: r.undoId, until: r.until, label: fmt.plural(r.deleted, 'person', 'people') });
      if (r.skipped.length) toast({ message: `${r.skipped.filter((x) => x.name).length || r.skipped.length} kept — ${why}`, tone: 'info' });
      void qc.invalidateQueries({ queryKey: ['people'] });
      void qc.invalidateQueries({ queryKey: ['structure'] });
      onDone();
      onClose();
    },
    onError: (e: Error) => setErr(e.message),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={500}
      title={`Delete ${fmt.plural(n, 'person', 'people')}?`}
      footer={
        <>
          <Button onClick={onClose} className="mr-auto">
            Cancel
          </Button>
          {onMakeInactive && (
            <Button icon="lock" loading={inactivePending} onClick={onMakeInactive}>
              Make inactive instead
            </Button>
          )}
          <Button variant="danger" icon="trash" disabled={!match} loading={del.isPending} onClick={() => del.mutate()}>
            Delete {fmt.int(n)}
          </Button>
        </>
      }
    >
      {err && <Notice tone="danger">{err}</Notice>}
      <div className="flex flex-col gap-1.5 rounded-10 border border-danger/25 bg-danger-wash px-3.5 py-3 text-13 text-ink-2">
        <b className="font-medium text-danger">They’re signed out and gone from every list at once.</b>
        <span>Their emails and roll numbers / employee IDs become free to use again. You can undo it for 15 minutes — after that it’s final. Each deletion is kept in the audit log.</span>
        <span className="text-125 text-ink-3">To keep them but stop sign-in, make them inactive instead.</span>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-125 font-medium text-ink-2">Who will be deleted · {fmt.int(n)}</span>
        <ul className="max-h-[148px] overflow-y-auto rounded-10 border border-hairline [scrollbar-width:thin]">
          {people.slice(0, SHOWN).map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 border-b border-line-soft px-3 py-1.5 text-125 last:border-b-0">
              <span className="truncate text-ink">{x.name}</span>
              {x.code && <span className="mono shrink-0 text-12 text-ink-4">{x.code}</span>}
            </li>
          ))}
          {n > SHOWN && <li className="px-3 py-1.5 text-12 text-ink-4">and {fmt.int(n - SHOWN)} more</li>}
        </ul>
      </div>
      <Field label={<>Type <b className="font-semibold text-ink">{n}</b> to confirm</>}>
        {(id) => (
          <Input
            id={id}
            data-autofocus
            inputMode="numeric"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setErr(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && match && del.mutate()}
            placeholder={String(n)}
            autoComplete="off"
          />
        )}
      </Field>
    </Dialog>
  );
}
