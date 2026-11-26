'use client';

/**
 * Platform → Team & access: the Kalvi team — everyone who can use the platform console — with their title, status,
 * last sign-in, the colleges they own (account owner) and what they did in the last 30 days. Add member gives a login
 * with a temporary password (they choose their own at first sign-in, as a College Admin does); a member's menu changes
 * the title or removes access (their sign-ins end at once). You can't remove yourself or the last member. Every change
 * is in Platform audit. Report: the team list. Server: GET/POST /platform/team, PATCH /platform/team/:id, POST …/remove.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { printable, type PrintColumn } from '@/components/lms/printable';
import { Button, Dialog, ErrorState, Field, Input, Menu, MenuItem, Status, Table, useConfirm, useToast, type Column } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { TeamMember } from '@/lib/platform';
import { ListPage, ReportAction } from '../_components/ListPage';

const STATUS: Record<string, { label: string; color: string }> = {
  ACTIVE: { label: 'Active', color: '#2F7A4D' },
  TEMPORARY_PASSWORD: { label: 'Temporary password', color: '#B26B00' },
  INVITED: { label: 'Invited', color: '#B26B00' },
  DISABLED: { label: 'Disabled', color: '#A3A6AC' },
};
const statusOf = (s: string) => STATUS[s] ?? { label: s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' '), color: '#A3A6AC' };

const REPORT_COLUMNS: PrintColumn[] = [
  { key: 'sno', label: 'S.No', num: true, w: 0.5 },
  { key: 'name', label: 'Name', w: 1.4 },
  { key: 'email', label: 'Email', w: 1.8 },
  { key: 'title', label: 'Title', w: 1.2 },
  { key: 'status', label: 'Status' },
  { key: 'lastSignIn', label: 'Last sign-in', w: 1.3 },
  { key: 'colleges', label: 'Colleges owned', num: true },
  { key: 'actions', label: 'Actions · 30 days', num: true },
];

export default function TeamPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const list = useQuery({ queryKey: ['platform', 'team'], queryFn: () => api.get<{ items: TeamMember[] }>('/platform/team') });
  const rows = list.data?.items ?? [];
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const done = (message: string) => {
    toast({ message, tone: 'success' });
    void qc.invalidateQueries({ queryKey: ['platform', 'team'] });
  };
  const remove = useMutation({
    mutationFn: (id: string) => api.post(`/platform/team/${id}/remove`, {}),
    onSuccess: () => done('Access removed'),
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });

  const columns: Column<TeamMember>[] = [
    { key: 'sno', header: 'S.No', width: '44px', render: (r) => <span className="num text-ink-3">{rows.indexOf(r) + 1}</span> },
    {
      key: 'name',
      header: 'Name',
      width: 'minmax(0,1.2fr)',
      render: (r) => (
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-medium">
            {r.name}
            {r.you && <span className="ml-1.5 text-115 font-medium text-ink-3">(you)</span>}
          </span>
          <span className="truncate text-115 text-ink-3">{r.email}</span>
        </span>
      ),
    },
    { key: 'title', header: 'Title', width: 'minmax(0,1fr)', render: (r) => <span className="truncate text-125 text-ink-2">{r.title}</span> },
    { key: 'status', header: 'Status', width: '150px', render: (r) => <Status color={statusOf(r.status).color}>{statusOf(r.status).label}</Status> },
    { key: 'last', header: 'Last sign-in', width: '140px', render: (r) => <span className="text-125 text-ink-3">{r.lastSignIn ? fmt.dayTime(r.lastSignIn) : 'Never'}</span> },
    { key: 'colleges', header: 'Colleges owned', width: '120px', align: 'right', render: (r) => <span className="num">{fmt.int(r.colleges)}</span> },
    { key: 'actions', header: 'Actions · 30 days', width: '130px', align: 'right', hideOnMobile: true, render: (r) => <span className="num text-ink-2">{fmt.int(r.actions30)}</span> },
    {
      key: 'menu',
      header: '',
      width: '44px',
      align: 'right',
      render: (r) => (
        <Menu
          align="right"
          trigger={({ toggle, open }) => (
            <button
              type="button"
              aria-label={`Options for ${r.name}`}
              aria-expanded={open}
              onClick={(e) => {
                e.stopPropagation();
                toggle();
              }}
              className="inline-flex h-7 w-7 items-center justify-center rounded-7 text-ink-3 hover:bg-shell hover:text-ink"
            >
              <Icon name="dots" size={16} />
            </button>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                icon="edit"
                onClick={() => {
                  close();
                  setEditing(r);
                }}
              >
                Change title
              </MenuItem>
              {!r.you && (
                <MenuItem
                  icon="trash"
                  onClick={async () => {
                    close();
                    if (await confirm({ title: `Remove ${r.name}'s access?`, body: 'They can no longer open the platform console, and their sign-ins end now. Their past changes stay in Platform audit.', action: 'Remove access' })) remove.mutate(r.id);
                  }}
                >
                  Remove access
                </MenuItem>
              )}
            </>
          )}
        </Menu>
      ),
    },
  ];

  const buildReport = async () =>
    printable({
      id: 'platform-team',
      title: 'Kalvi team',
      columns: REPORT_COLUMNS,
      rows: rows.map((m, i) => ({ sno: i + 1, name: m.name, email: m.email, title: m.title, status: statusOf(m.status).label, lastSignIn: m.lastSignIn ? fmt.dayTime(m.lastSignIn) : 'Never', colleges: fmt.int(m.colleges), actions: fmt.int(m.actions30) })),
      counts: `${fmt.int(rows.length)} ${rows.length === 1 ? 'member' : 'members'}`,
      filename: 'kalvi-team',
      rowNoun: ['member', 'members'],
      empty: 'No team members.',
      meta: 'Platform console',
      signatory: 'Authorised signatory',
    });

  return (
    <ListPage
      title="Team & access"
      meta={list.data ? `${fmt.int(rows.length)} ${rows.length === 1 ? 'member' : 'members'}` : undefined}
      actions={
        <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
          Add member
        </Button>
      }
    >
      <div className="flex flex-wrap items-center justify-end gap-2">
        <ReportAction build={buildReport} disabled={!list.data} />
      </div>
      {list.isError ? (
        <ErrorState message={(list.error as Error).message} onRetry={() => list.refetch()} />
      ) : (
        <div className="overflow-hidden rounded-12 border border-card bg-white">
          <Table label="Kalvi team" columns={columns} rows={rows} rowKey={(r) => r.id} loading={list.isLoading} rowHeight={56} empty={<p className="py-8 text-center text-13 text-ink-3">No team members</p>} />
        </div>
      )}
      {adding && <AddMember onClose={() => setAdding(false)} onDone={() => (setAdding(false), done('Member added'))} />}
      {editing && <EditTitle m={editing} onClose={() => setEditing(null)} onDone={() => (setEditing(null), done('Title changed'))} />}
    </ListPage>
  );
}

/** A new member: name, email, title and a temporary password they replace at first sign-in. */
function AddMember({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ name: '', email: '', title: '', password: '' });
  const ok = v.name.trim().length >= 2 && /\S+@\S+\.\S+/.test(v.email.trim()) && v.password.length >= 8;
  const m = useMutation({ mutationFn: () => api.post('/platform/team', { ...v, title: v.title.trim() || undefined }), onSuccess: onDone, onError: (e) => toast({ message: (e as Error).message, tone: 'error' }) });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Add a team member"
      width={480}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={m.isPending} disabled={!ok} onClick={() => m.mutate()}>
            Add member
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3.5">
        <Field label="Name">{(id) => <Input id={id} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} data-autofocus />}</Field>
        <Field label="Email">{(id) => <Input id={id} type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} />}</Field>
        <Field label="Title">{(id) => <Input id={id} value={v.title} placeholder="Platform team" onChange={(e) => setV({ ...v, title: e.target.value })} />}</Field>
        <Field label="Temporary password" help="At least 8 characters. They choose their own at first sign-in.">
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />}
        </Field>
      </div>
    </Dialog>
  );
}

function EditTitle({ m, onClose, onDone }: { m: TeamMember; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(m.title);
  const save = useMutation({ mutationFn: () => api.patch(`/platform/team/${m.id}`, { title }), onSuccess: onDone, onError: (e) => toast({ message: (e as Error).message, tone: 'error' }) });
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${m.name}'s title`}
      width={420}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={save.isPending} disabled={title.trim().length < 2 || title.trim() === m.title} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <Field label="Title">{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} data-autofocus />}</Field>
    </Dialog>
  );
}
