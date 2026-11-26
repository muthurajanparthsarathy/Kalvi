'use client';

/**
 * "Send notification" on any people list (Placement → Registrations, Participation, People …): tick people, then send
 * them a message — to their Kalvi inbox (a pop-up if they're signed in), by email, or both. Staff only.
 */
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Checkbox, Dialog, Field, Input, Notice, Textarea, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';

type Sent = { sent: number; inbox: number; email: number; noEmail: number; skipped: number };
/** What the message starts with on a list — and where it opens for the people who get it. */
export type NoticeDraft = { title?: string; message?: string; href?: string; hrefLabel?: string };

/** Staff can send; students never see the action. */
export function useCanSendNotices() {
  const { data: me } = useMe();
  return me?.kind === 'college' && !!me.user.kind && me.user.kind !== 'STUDENT';
}

const plural = (n: number, one = 'person', many = 'people') => `${fmt.int(n)} ${n === 1 ? one : many}`;

export function SendNoticeDialog({ userIds, names, from, draft, onClose, onSent }: { userIds: string[]; names?: string[]; from: string; draft?: NoticeDraft; onClose: () => void; onSent?: () => void }) {
  const toast = useToast();
  const [inbox, setInbox] = useState(true);
  const [email, setEmail] = useState(true);
  const [title, setTitle] = useState(draft?.title ?? '');
  const [message, setMessage] = useState(draft?.message ?? '');
  const [link, setLink] = useState(!!draft?.href);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const send = useMutation({
    mutationFn: () => api.post<Sent>('/notifications/send', { userIds, inbox, email, title: title.trim(), message: message.trim(), href: link ? draft?.href : undefined, from }),
    onSuccess: (r) => {
      const via = [r.inbox && 'inbox', r.email && 'email'].filter(Boolean).join(' and ');
      const extra = [r.noEmail && `${plural(r.noEmail)} without an email got it in the inbox only`, r.skipped && `${plural(r.skipped)} skipped (removed or inactive)`].filter(Boolean).join(' · ');
      toast({ message: `Sent to ${plural(r.sent)} by ${via || 'inbox'}${extra ? ` · ${extra}` : ''}` });
      onSent?.();
      onClose();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError) setErrs(e.fieldErrors);
      toast({ message: e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : e.message, tone: 'error' });
    },
  });
  const ready = (inbox || email) && title.trim().length >= 3 && message.trim().length > 0;
  const who = names?.length === 1 ? names[0]! : plural(userIds.length);
  const channel = (on: boolean, set: (v: boolean) => void, icon: 'inbox' | 'mail', label: string, hint: string) => (
    <label className={cx('flex flex-1 cursor-pointer items-start gap-2.5 rounded-10 border px-3 py-2.5 transition-colors', on ? 'border-ink bg-subtle' : 'border-control hover:border-check')}>
      <Checkbox label={label} checked={on} onChange={set} className="mt-0.5" />
      <span className="flex min-w-0 flex-col">
        <span className="flex items-center gap-1.5 text-13 font-medium">
          <Icon name={icon} size={14} />
          {label}
        </span>
        <span className="text-12 text-ink-3">{hint}</span>
      </span>
    </label>
  );

  return (
    <Dialog
      open
      onClose={onClose}
      width={540}
      title={`Send a notification to ${who}`}
      description={names && names.length > 1 ? `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${plural(names.length - 3, 'other', 'others')}` : ''}` : undefined}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="check" disabled={!ready} loading={send.isPending} onClick={() => send.mutate()}>
            Send{inbox && email ? '' : inbox ? ' to inbox' : ' email'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <span className="text-125 font-medium text-[#2B2D31]">
          Send by<span className="text-danger"> *</span>
        </span>
        <div className="flex gap-2 max-[520px]:flex-col">
          {channel(inbox, setInbox, 'inbox', 'Inbox', 'In their Kalvi inbox — a pop-up if they’re signed in')}
          {channel(email, setEmail, 'mail', 'Email', 'To the email address on their account')}
        </div>
        {!inbox && !email && <span className="text-12 text-danger">Pick Inbox, Email or both</span>}
      </div>
      <Field label="Title" required error={errs.title}>
        {(id) => <Input id={id} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Complete your placement registration" />}
      </Field>
      <Field label="Message" required error={errs.message} help={`${fmt.int(message.length)} / 2,000`}>
        {(id) => <Textarea id={id} value={message} maxLength={2000} rows={5} onChange={(e) => setMessage(e.target.value)} placeholder="Type the message they’ll see" />}
      </Field>
      {draft?.href && (
        <label className="flex cursor-pointer items-center gap-2 text-13">
          <Checkbox label="Add a link" checked={link} onChange={setLink} />
          Add a button that opens {draft.hrefLabel ?? 'the page'}
        </label>
      )}
      {email && <Notice tone="info">The email comes from the college, signed with your name. People without an email address get it in the inbox only.</Notice>}
    </Dialog>
  );
}
