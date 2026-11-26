'use client';

/**
 * Registration review — one student's complete four-step registration with every uploaded document.
 * Department staff approve/reject each document and tick “details checked” → DPC.Verification;
 * the Placement Officer then approves the registration → PC.Confirmation (drive pool).
 * The page is pinned to the window: the registration scrolls on the left; the review panel stays put on the right,
 * with the decision (highlighted Reject and Approve / Confirm) fixed at its foot.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Button, Checkbox, Dialog, ErrorState, Field, Input, Notice, SkeletonLines, Status, Textarea, Timeline, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { DocBadge } from '@/components/placement/hub/fields';
import { useViewDoc } from '@/components/placement/hub/hooks';
import { RegistrationSummary } from '@/components/placement/hub/summary';
import { CodingProfileCard } from '@/components/placement/coding/CodingProfileCard';
import { studentCodingKey } from '@/components/placement/coding/parts';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { REVIEW_TONE, type Catalog, type Derived, type Doc, type Identity, type Profile, type RegWindow, type ReviewStatus, type Slot } from '@/lib/placementHub';
import { useMe } from '@/lib/session';

type Detail = {
  userId: string;
  participation: { status: string; label: string };
  identity: Identity;
  registration: { state: 'NOT_STARTED' | 'DRAFT' | 'SUBMITTED'; reviewStatus: ReviewStatus; reviewLabel: string; reviewNote: string | null; submittedAt: string | null; savedAt: string | null; detailsReviewedAt: string | null; detailsReviewedBy: string | null; codingReviewedAt: string | null; codingReviewedBy: string | null; approvedAt: string | null; verifiedAt: string | null; verifiedBy: string | null };
  /** This class's DPC and PC reviewers (most specific assignment), and what this viewer is waiting for. */
  reviewers: { dpc: Array<{ userId: string; name: string }>; pc: Array<{ userId: string; name: string }> };
  waiting: string | null;
  profile: Profile;
  slots: Slot[];
  derived: Derived;
  documents: Doc[];
  previousDocuments: Doc[];
  history: Array<{ id: string; label: string; by: string | null; at: string }>;
  blockers: string[];
  window: RegWindow;
  can: { review: boolean; verify: boolean; confirm: boolean; approve: boolean; stage: 'verification' | 'confirmation'; approveLabel: string; rejectLabel: string; requestChanges: boolean; delete: boolean };
  catalog: Catalog;
};

export default function ReviewRegistration() {
  const { userId } = useParams<{ userId: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const view = useViewDoc();
  const key = ['placement', 'registrations', 'detail', userId];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Detail>(`/placement/registrations/${userId}`), retry: false });
  const [rejecting, setRejecting] = useState<Doc | null>(null);
  const [changes, setChanges] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const done = (r: Detail, msg?: string) => {
    qc.setQueryData(key, r);
    void qc.invalidateQueries({ queryKey: ['placement', 'registrations'], predicate: (x) => x.queryKey[2] !== 'detail' });
    if (msg) toast({ message: msg });
  };
  const fail = (e: Error) => toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' });
  const reviewDoc = useMutation({
    mutationFn: (v: { id: string; status: 'APPROVED' | 'REJECTED'; remarks?: string }) => api.post<Detail>(`/placement/registrations/documents/${v.id}/review`, { status: v.status, remarks: v.remarks }),
    onSuccess: (r, v) => {
      done(r, v.status === 'REJECTED' ? 'Rejected — the student was told why' : undefined);
      setRejecting(null);
    },
    onError: fail,
  });
  const details = useMutation({ mutationFn: (reviewed: boolean) => api.post<Detail>(`/placement/registrations/${userId}/details-reviewed`, { reviewed }), onSuccess: (r) => done(r), onError: fail });
  const codingChecked = useMutation({
    mutationFn: (reviewed: boolean) => api.post<Detail>(`/placement/registrations/${userId}/coding-reviewed`, { reviewed }),
    onSuccess: (r) => {
      done(r);
      void qc.invalidateQueries({ queryKey: studentCodingKey(userId) });
    },
    onError: fail,
  });
  const approveAll = useMutation({
    mutationFn: () => api.post<Detail>(`/placement/registrations/${userId}/approve-all`),
    onSuccess: (r) => done(r, r.registration.reviewStatus === 'APPROVED' ? 'Confirmed (PC) — the student is in the drive pool and was told' : `Verified (DPC) — the student was told; ${r.reviewers.pc.length ? r.reviewers.pc.map((x) => x.name).join(', ') : 'the Placement Officer'} confirms next`),
    onError: fail,
  });
  const del = useMutation({
    mutationFn: () => api.del(`/placement/registrations/${userId}`),
    onSuccess: () => {
      toast({ message: 'Registration deleted' });
      void qc.invalidateQueries({ queryKey: ['placement', 'registrations'] });
      router.push('/placement/registrations?view=students');
    },
    onError: fail,
  });

  const d = q.data;
  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!d) return <SkeletonLines rows={10} className="p-8" />;
  const reg = d.registration;
  const id = d.identity;
  const docs = d.documents;
  const n = (s: Doc['status']) => docs.filter((x) => x.status === s).length;
  const confirming = d.can.stage === 'confirmation';
  const hasCoding = Object.values(d.profile.certifications.coding ?? {}).some(Boolean);
  const deciding = d.can.approve || d.can.requestChanges;
  // What the fixed foot of the panel says: the decision when it's this viewer's, otherwise where the registration stands.
  const state: { title: string; text: string; tone: 'ok' | 'warn' | 'danger' | 'muted' } =
    reg.state !== 'SUBMITTED'
      ? { title: 'Not submitted yet', text: 'Review starts after the student submits.', tone: 'muted' }
      : reg.reviewStatus === 'APPROVED'
        ? { title: `Confirmed${reg.approvedAt ? ` ${fmt.dayTime(reg.approvedAt)}` : ''}`, text: 'The student is in the drive pool.', tone: 'ok' }
        : reg.reviewStatus === 'CHANGES_REQUIRED'
          ? { title: 'Sent back to the student', text: reg.reviewNote ?? 'Waiting for them to correct and resubmit.', tone: 'danger' }
          : d.can.approve
            ? confirming
              ? { title: 'PC confirmation — your decision', text: 'Confirm puts the student in the drive pool. Not confirm sends it back with your reason.', tone: 'warn' }
              : { title: 'DPC verification — your decision', text: 'Approve accepts every document and verifies the registration. Reject sends it back with your reason.', tone: 'warn' }
            : d.can.requestChanges
              ? { title: 'DPC verification — your decision', text: 'A document is rejected — send it back so the student can replace it.', tone: 'danger' }
              : reg.reviewStatus === 'VERIFIED'
                ? { title: `Verified (DPC)${reg.verifiedBy ? ` by ${reg.verifiedBy}` : ''}`, text: d.waiting ?? 'PC confirmation is next.', tone: 'ok' }
                : {
                    title: 'Waiting for DPC verification',
                    text: d.reviewers.dpc.length ? `${d.reviewers.dpc.map((x) => x.name).join(', ')} checks the documents and details first — PC can confirm only after that.` : 'No DPC is assigned for this class yet, so the Placement Officer verifies — PC can confirm only after that.',
                    tone: 'warn',
                  };
  // Who does each step for this student's class (DPC / PC reviewers; the Placement Officer when nobody is assigned).
  const who = (list: Array<{ name: string }>) => (list.length ? list.map((x) => x.name).join(', ') : 'Placement Officer');

  const renderDoc = (x: Doc) => (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void view(x)} className="text-link hover:underline">
        {x.name}
      </button>
      <DocBadge doc={x} />
      {d.can.review && <DocActions doc={x} busy={reviewDoc.isPending} onApprove={() => reviewDoc.mutate({ id: x.id, status: 'APPROVED' })} onReject={() => setRejecting(x)} />}
      {x.status === 'REJECTED' && x.remarks && <span className="text-12 text-danger">— {x.remarks}</span>}
    </span>
  );

  return (
    <div className="flex h-[calc(var(--app-h)-18px)] flex-col max-[900px]:h-[calc(var(--app-h)-48px)]">
      <PageBar crumbs={[{ label: 'Placement', href: '/placement' }, { label: 'Registrations', href: '/placement/registrations' }, { label: 'Students', href: '/placement/registrations?view=students' }, id.name]} />
      <div className="flex min-h-0 flex-1 overflow-hidden max-[1100px]:flex-col max-[1100px]:overflow-y-auto">
        <div className="relative min-w-0 flex-1 overflow-y-auto bg-shell p-6 max-[1100px]:flex-none max-[1100px]:overflow-visible max-[900px]:p-3">
          <div className="mx-auto flex max-w-[860px] flex-col gap-4">
            <section className="flex flex-wrap items-center gap-4 rounded-14 border border-card bg-white p-5">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-shell text-16 font-semibold">{fmt.initials(id.name)}</span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <h1 className="text-20 font-semibold">
                  {id.name} {id.initial}
                </h1>
                <span className="text-13 text-ink-3">
                  <span className="mono">{id.roll}</span> · {id.degreeShort || id.degree} {id.department || id.departmentCode}
                  {id.section && ` · Section ${id.section}`} · {id.batch}
                </span>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Status tone={reg.state === 'SUBMITTED' ? REVIEW_TONE[reg.reviewStatus] : 'neutral'}>{reg.state === 'SUBMITTED' ? reg.reviewLabel : reg.state === 'DRAFT' ? 'Draft — not submitted' : 'Not started'}</Status>
                <span className="text-12 text-ink-3">
                  {reg.submittedAt ? `Submitted ${fmt.dayTime(reg.submittedAt)}` : reg.savedAt ? `Last saved ${fmt.dayTime(reg.savedAt)}` : ''}
                  {d.window.state === 'OPEN' ? ` · student can edit until ${fmt.dayTime(d.window.closesAt)}` : d.window.state === 'SCHEDULED' ? ` · editing opens ${fmt.dayTime(d.window.opensAt)}` : ' · editing closed'}
                </span>
              </div>
            </section>
            {reg.state !== 'SUBMITTED' && <Notice tone="info">The student hasn’t submitted yet — you can look, but review starts after they submit.</Notice>}
            {reg.reviewStatus === 'CHANGES_REQUIRED' && <Notice tone="danger">Changes required{reg.reviewNote ? `: ${reg.reviewNote}` : ' — a document was rejected.'} Waiting for the student to fix and resubmit.</Notice>}
            <RegistrationSummary profile={d.profile} identity={id} derived={d.derived} docs={docs} renderDoc={renderDoc} onView={(x) => void view(x)} />
            <CodingProfileCard userId={userId} />
          </div>
        </div>

        {/* Review panel: fixed to the window — its body scrolls, the decision stays at its foot. */}
        <aside className="flex w-[360px] shrink-0 flex-col border-l border-line bg-white max-[1100px]:w-full max-[1100px]:border-l-0 max-[1100px]:border-t">
          <div className="relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5 max-[1100px]:overflow-visible">
            <div className="flex flex-col gap-2">
              <h2 className="text-14 font-semibold">Verification</h2>
              <div className="grid grid-cols-3 gap-1.5 text-center">
                {[
                  ['Approved', n('APPROVED'), 'text-ok'],
                  ['To review', n('PENDING'), 'text-warn-ink'],
                  ['Rejected', n('REJECTED'), 'text-danger'],
                ].map(([l, v, c]) => (
                  <div key={l as string} className="rounded-8 bg-subtle px-2 py-2">
                    <b className={cx('num block text-18', v ? (c as string) : 'text-ink-4')}>{v as number}</b>
                    <span className="text-11 text-ink-3">{l}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-12 font-medium text-ink-3">Documents · {docs.length}</span>
              {docs.length === 0 && <p className="text-13 text-ink-3">No documents uploaded — all are optional. Check the details and marks before verifying.</p>}
              {docs.map((x) => (
                <div key={x.id} className="flex flex-col gap-1 border-b border-line-soft py-2 last:border-b-0">
                  <div className="flex items-start gap-2">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <button type="button" onClick={() => void view(x)} className="truncate text-left text-13 font-medium hover:underline" title={x.name}>
                        {x.label}
                      </button>
                      <span className="text-11 text-ink-4">
                        {x.section} · {x.reviewedBy ? `${x.status === 'PENDING' ? 'uploaded' : x.status.toLowerCase()} by ${x.reviewedBy} ${fmt.day(x.reviewedAt)}` : `uploaded ${fmt.day(x.uploadedAt)}`}
                      </span>
                    </span>
                    <DocBadge doc={x} />
                  </div>
                  {x.remarks && <span className="text-12 text-ink-3">“{x.remarks}”</span>}
                  {d.can.review && <DocActions doc={x} busy={reviewDoc.isPending} onApprove={() => reviewDoc.mutate({ id: x.id, status: 'APPROVED' })} onReject={() => setRejecting(x)} full />}
                </div>
              ))}
            </div>

            {reg.state === 'SUBMITTED' && (
              <label className={cx('flex items-start gap-2.5 rounded-10 border p-3 text-13', reg.detailsReviewedAt ? 'border-accent/30 bg-accent-wash' : 'border-line')}>
                <Checkbox label="Details and marks checked" checked={!!reg.detailsReviewedAt} disabled={!d.can.review || details.isPending} onChange={(v) => details.mutate(v)} className="mt-0.5" />
                <span className="flex flex-col">
                  <b className="font-medium">Details and marks checked</b>
                  <span className="text-12 text-ink-3">{reg.detailsReviewedAt ? `By ${reg.detailsReviewedBy ?? 'staff'} · ${fmt.dayTime(reg.detailsReviewedAt)}` : 'Education marks, arrears and assessment scores match the documents.'}</span>
                </span>
              </label>
            )}

            {reg.state === 'SUBMITTED' && hasCoding && (
              <label className={cx('flex items-start gap-2.5 rounded-10 border p-3 text-13', reg.codingReviewedAt ? 'border-accent/30 bg-accent-wash' : 'border-line')}>
                <Checkbox label="Coding usernames checked" checked={!!reg.codingReviewedAt} disabled={!d.can.review || codingChecked.isPending} onChange={(v) => codingChecked.mutate(v)} className="mt-0.5" />
                <span className="flex flex-col">
                  <b className="font-medium">Coding usernames checked</b>
                  <span className="text-12 text-ink-3">{reg.codingReviewedAt ? `By ${reg.codingReviewedBy ?? 'staff'} · ${fmt.dayTime(reg.codingReviewedAt)}` : 'Each username opens a profile in this student’s name (see Coding profile).'}</span>
                </span>
              </label>
            )}

            {d.blockers.length > 0 && (
              <div className="flex flex-col gap-1 rounded-10 bg-warn-wash px-3 py-2.5 text-12 text-warn-text">
                <b className="font-semibold">Still to check</b>
                {d.blockers.map((b) => (
                  <span key={b}>• {b}</span>
                ))}
              </div>
            )}

            {d.previousDocuments.length > 0 && (
              <details className="text-13">
                <summary className="cursor-pointer text-12 font-medium text-ink-3">Replaced files · {d.previousDocuments.length}</summary>
                {d.previousDocuments.map((x) => (
                  <div key={x.id} className="flex items-center gap-2 border-b border-line-soft py-1.5 last:border-b-0">
                    <button type="button" onClick={() => void view(x)} className="min-w-0 flex-1 truncate text-left hover:underline">
                      {x.label}
                    </button>
                    <span className="text-11 text-ink-4">{x.status === 'PENDING' ? 'not reviewed' : x.status.toLowerCase()}</span>
                  </div>
                ))}
              </details>
            )}

            {d.history.length > 0 && (
              <div className="flex flex-col gap-2">
                <span className="text-12 font-medium text-ink-3">History</span>
                <Timeline items={d.history.slice(0, 12).map((h, i) => ({ label: h.label, meta: `${fmt.dayTime(h.at)}${h.by ? ` · ${h.by}` : ''}`, state: i === 0 ? 'current' : 'done' }))} />
              </div>
            )}

            {d.can.delete && (
              <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)} icon="trash" className="self-start">
                Delete registration
              </Button>
            )}
          </div>

          {/* The decision — always in view. Reject is a clear red, Approve / Confirm the black primary. */}
          <footer className="shrink-0 border-t border-line bg-white px-5 pb-5 pt-4 shadow-[0_-10px_20px_-16px_rgb(23_24_27/.35)] max-[1100px]:sticky max-[1100px]:bottom-0">
            <div className={cx('flex items-start gap-2.5', deciding && 'mb-3')} aria-live="polite">
              <span className={cx('mt-[5px] size-2 shrink-0 rounded-full', { ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger', muted: 'bg-ink-5' }[state.tone])} />
              <span className="flex min-w-0 flex-col gap-0.5">
                <b className="text-13 font-semibold text-ink">{state.title}</b>
                <span className="text-12 leading-snug text-ink-3">{state.text}</span>
                <span className="text-115 leading-snug text-ink-4">DPC {who(d.reviewers.dpc)} · PC {who(d.reviewers.pc)}</span>
              </span>
            </div>
            {deciding && (
              <div className="flex gap-2">
                {d.can.requestChanges && (
                  <Button
                    size="lg"
                    variant="danger"
                    icon="x"
                    onClick={() => setChanges(true)}
                    className="h-10! flex-1 border-danger/45! bg-danger-wash! text-danger! hover:border-danger! hover:bg-danger! hover:text-white!"
                    title="Send it back to the student with your reason"
                  >
                    {d.can.rejectLabel}
                  </Button>
                )}
                {d.can.approve && (
                  <Button
                    size="lg"
                    variant="primary"
                    icon="check"
                    loading={approveAll.isPending}
                    onClick={() => approveAll.mutate()}
                    className="h-10! flex-[1.4] shadow-[0_1px_2px_rgb(23_24_27/.18),0_4px_12px_-4px_rgb(23_24_27/.4)]"
                    title={d.can.approveLabel}
                  >
                    {confirming ? 'Confirm' : 'Approve'}
                  </Button>
                )}
              </div>
            )}
          </footer>
        </aside>
      </div>

      <RejectDialog doc={rejecting} busy={reviewDoc.isPending} onClose={() => setRejecting(null)} onReject={(remarks) => rejecting && reviewDoc.mutate({ id: rejecting.id, status: 'REJECTED', remarks })} />
      <ChangesDialog open={changes} userId={userId} onClose={() => setChanges(false)} onDone={(r) => (done(r, 'Rejected — the student was told why and can resubmit'), setChanges(false))} />
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${id.name}’s registration?`}
        description="Their details and uploaded documents are removed and they go back to Interested — they’ll need to register again. This can’t be undone."
        footer={
          <>
            <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()} icon="trash">
              Delete registration
            </Button>
          </>
        }
      />
    </div>
  );
}

function DocActions({ doc, busy, onApprove, onReject, full }: { doc: Doc; busy: boolean; onApprove: () => void; onReject: () => void; full?: boolean }) {
  return (
    <span className={cx('inline-flex gap-1', full && 'pt-0.5')}>
      {doc.status !== 'APPROVED' && (
        <button type="button" disabled={busy} onClick={onApprove} className="inline-flex h-6 items-center gap-1 rounded-6 border border-ok/30 bg-white px-2 text-12 font-medium text-ok hover:bg-accent-wash disabled:opacity-50">
          <Icon name="check" size={11} strokeWidth={2.5} />
          Approve
        </button>
      )}
      {doc.status !== 'REJECTED' && (
        <button type="button" disabled={busy} onClick={onReject} className="inline-flex h-6 items-center gap-1 rounded-6 border border-danger/30 bg-white px-2 text-12 font-medium text-danger hover:bg-danger-wash disabled:opacity-50">
          <Icon name="x" size={11} strokeWidth={2.5} />
          Reject
        </button>
      )}
    </span>
  );
}

function RejectDialog({ doc, busy, onClose, onReject }: { doc: Doc | null; busy: boolean; onClose: () => void; onReject: (remarks: string) => void }) {
  const [remarks, setRemarks] = useState('');
  return (
    <Dialog
      open={!!doc}
      onClose={() => (setRemarks(''), onClose())}
      title={`Reject ${doc?.label ?? 'document'}?`}
      description="The student sees this reason and can upload a corrected file."
      footer={
        <>
          <Button onClick={() => (setRemarks(''), onClose())}>Cancel</Button>
          <Button variant="danger" loading={busy} disabled={remarks.trim().length < 3} onClick={() => (onReject(remarks.trim()), setRemarks(''))}>
            Reject document
          </Button>
        </>
      }
    >
      <Field label="Reason" required>
        {(id) => <Textarea id={id} autoFocus value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="For example: the scan is blurred and the marks aren’t readable" maxLength={500} />}
      </Field>
    </Dialog>
  );
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

function ChangesDialog({ open, userId, onClose, onDone }: { open: boolean; userId: string; onClose: () => void; onDone: (r: Detail) => void }) {
  const [note, setNote] = useState('');
  const { data: me } = useMe();
  // The registration reopens for the student to correct it — until this date and time (default 3 days, 18:00).
  const initial = useMemo(() => {
    const x = new Date(new Date(me?.now ?? Date.now()).getTime() + 3 * 86_400_000);
    x.setHours(18, 0, 0, 0);
    return toLocalInput(x);
  }, [me?.now]);
  const [until, setUntil] = useState('');
  const toast = useToast();
  const m = useMutation({
    mutationFn: () => api.post<Detail>(`/placement/registrations/${userId}/request-changes`, { note: note.trim(), until: new Date(until || initial).toISOString() }),
    onSuccess: (r) => {
      setNote('');
      onDone(r);
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' }),
  });
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Reject this registration?"
      description="It goes back to the student with your reason — their inbox links straight to the form to correct and resubmit. If it was approved, they leave the drive pool until it’s approved again."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={m.isPending} disabled={note.trim().length < 5} onClick={() => m.mutate()}>
            Reject and notify student
          </Button>
        </>
      }
    >
      <Field label="Reason for rejection" required help="Say exactly what to fix — for example, which marksheet or mark is wrong.">
        {(id) => <Textarea id={id} autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: your UG semester 4 GPA doesn’t match the marksheet" maxLength={500} />}
      </Field>
      <Field label="Student can correct it until" help="Their registration opens for editing until then; after that it’s read-only again.">
        {(id) => <Input id={id} type="datetime-local" value={until || initial} onChange={(e) => setUntil(e.target.value)} className="max-w-[240px]" />}
      </Field>
    </Dialog>
  );
}
