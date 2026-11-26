'use client';

/**
 * Registrations → Student-wise list → bottom bar: approve or send back the ticked registrations in one go.
 * Approve is one stage each, as on a student's page: DPC verification (pending ones whose DPC is you) or PC
 * confirmation (verified ones whose PC is you). Anything that can't be done is skipped and listed with why.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Dialog, Field, Notice, Textarea, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { fmt } from '@/lib/format';

type Result = { verified: number; confirmed: number; returned: number; skipped: Array<{ name: string; why: string }> };
const plural = (n: number, one = 'registration', many = 'registrations') => `${fmt.int(n)} ${n === 1 ? one : many}`;

function useBulk(onDone: () => void, onClose: () => void) {
  const qc = useQueryClient();
  const toast = useToast();
  const [result, setResult] = useState<Result | null>(null);
  const m = useMutation({
    mutationFn: (body: { userIds: string[]; action: 'approve' | 'changes'; note?: string }) => api.post<Result>('/placement/registrations/bulk', body),
    onSuccess: (r) => {
      const did = [r.verified && `${fmt.int(r.verified)} verified`, r.confirmed && `${fmt.int(r.confirmed)} confirmed`, r.returned && `${plural(r.returned)} sent back`].filter(Boolean).join(' · ');
      toast({ message: `${did || 'Nothing changed'}${r.skipped.length ? ` · ${fmt.int(r.skipped.length)} skipped` : ''}`, tone: !did ? 'error' : undefined });
      void qc.invalidateQueries({ queryKey: ['placement'] });
      onDone();
      // Skipped ones stay on screen, with why; otherwise the dialog closes.
      if (r.skipped.length) setResult(r);
      else onClose();
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : e.message, tone: 'error' }),
  });
  return { m, result };
}

function Skipped({ r }: { r: Result }) {
  return (
    <Notice tone="warn">
      <span className="flex flex-col gap-1">
        <b className="font-medium">{plural(r.skipped.length)} skipped</b>
        {r.skipped.slice(0, 8).map((s, i) => (
          <span key={i} className="text-12">
            {s.name} — {s.why}
          </span>
        ))}
        {r.skipped.length > 8 && <span className="text-12">and {fmt.int(r.skipped.length - 8)} more</span>}
      </span>
    </Notice>
  );
}

/** "Verify / Confirm n": `verify` = pending ones whose DPC is the viewer, `confirm` = verified ones whose PC is the viewer. */
export function BulkApproveDialog({ verify, confirm, others, onClose, onDone }: { verify: string[]; confirm: string[]; others: number; onClose: () => void; onDone: () => void }) {
  const { m, result } = useBulk(onDone, onClose);
  const ids = [...verify, ...confirm];
  if (result) {
    return (
      <Dialog open onClose={onClose} width={500} title="Approved — some were skipped" footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
        <Skipped r={result} />
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onClose={onClose}
      width={500}
      title={`Approve ${plural(ids.length)}?`}
      description="One step each — the same as Approve on a student’s page."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="check" loading={m.isPending} onClick={() => m.mutate({ userIds: ids, action: 'approve' })}>
            Approve {fmt.int(ids.length)}
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-2 text-13">
        {verify.length > 0 && (
          <li>
            <b className="font-medium">DPC verification · {plural(verify.length)}</b> — their documents are marked approved and the details and marks as checked. Their PC confirms next.
          </li>
        )}
        {confirm.length > 0 && (
          <li>
            <b className="font-medium">PC confirmation · {plural(confirm.length)}</b> — confirmed students join the drive pool and count for open drives they’re eligible for.
          </li>
        )}
      </ul>
      {others > 0 && <p className="text-12 text-ink-3">{plural(others, 'other ticked student isn’t', 'other ticked students aren’t')} waiting for you, so {others === 1 ? 'it’s' : 'they’re'} left as {others === 1 ? 'it is' : 'they are'}.</p>}
      <p className="text-12 text-ink-3">Each student gets an inbox message and an email.</p>
    </Dialog>
  );
}

/** "Send back n": the registrations go back to the students with a note; they can correct and resubmit for a few days. */
export function BulkSendBackDialog({ ids, others, onClose, onDone }: { ids: string[]; others: number; onClose: () => void; onDone: () => void }) {
  const { m, result } = useBulk(onDone, onClose);
  const [note, setNote] = useState('');
  if (result) {
    return (
      <Dialog open onClose={onClose} width={500} title="Sent back — some were skipped" footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
        <Skipped r={result} />
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title={`Send back ${plural(ids.length)}?`}
      description="They aren’t verified or confirmed until the students correct and resubmit. Any drive they’re already in is flagged."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={m.isPending} disabled={note.trim().length < 5} onClick={() => m.mutate({ userIds: ids, action: 'changes', note: note.trim() })}>
            Send back {fmt.int(ids.length)}
          </Button>
        </>
      }
    >
      <Field label="What should they change?" required help="Every student sees this note, in their inbox and by email.">
        {(id) => <Textarea id={id} value={note} maxLength={500} rows={4} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Upload your semester 4 mark sheet and check your CGPA" />}
      </Field>
      {others > 0 && <p className="text-12 text-ink-3">{plural(others, 'other ticked student', 'other ticked students')} can’t be sent back by you (not submitted, already sent back, or not your class) — left as they are.</p>}
    </Dialog>
  );
}
