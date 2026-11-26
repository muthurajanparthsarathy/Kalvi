'use client';

/**
 * Enrolment — a course's People (staff with their course role, then students with their status — filtered by status and
 * section, picked to set a status or take off several at once; the bulk enrolments kept on it, each with Sync), and the
 * Enrol drawer (by group: the students — or staff — of a degree / department / batch / section listed to
 * tick, everyone or some; by name: search students or staff), opened from the course or from LMS → Courses.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Avatar, BulkBar, BulkButton, Button, Checkbox, Dialog, Drawer, EmptyState, ErrorState, Field, Menu, MenuItem, MultiSelect, Notice, Pager, SearchInput, Segmented, Select, SkeletonLines, Textarea, Toggle, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { ENROL_STATUS, ENROL_STATUSES, namedOnly, ROLE, useLmsOptions, type CourseRole, type EnrolStatus, type Person } from '@/lib/lms';
import { SectionHead } from './Bits';

type Member = {
  id: string;
  role: CourseRole;
  status: EnrolStatus;
  statusNote: string | null;
  statusAt: string | null;
  ruleId: string | null;
  addedAt: string;
  user: Person;
};
type Rule = {
  id: string;
  people: 'STUDENTS' | 'STAFF';
  role: CourseRole;
  label: string;
  count: number;
  syncedAt: string;
};
type PeopleData = {
  can: {
    enrol: boolean;
    unenrol: boolean;
    give: CourseRole[];
    remove: CourseRole[];
  };
  items: Member[];
  rules: Rule[];
};

/** Rows a page of the course's people list shows (LMS shows 10). */
const PAGE = 10;
/** The roster's columns: tick · user ID · name · email · role · status · enrolled on · batch & section · actions. */
const ROSTER_COLS = 'grid grid-cols-[20px_minmax(96px,.75fr)_minmax(170px,1.4fr)_minmax(170px,1.3fr)_96px_128px_100px_minmax(110px,.9fr)_92px] items-center gap-3';
const ROLE_TONE: Record<CourseRole, string> = {
  TEACHER: 'bg-accent-wash text-accent',
  EDITOR: 'bg-accent-wash text-accent',
  ASSISTANT: 'bg-accent-wash text-accent',
  STUDENT: 'bg-shell text-ink-2',
};
const ROLES: CourseRole[] = ['TEACHER', 'EDITOR', 'ASSISTANT', 'STUDENT'];
/** A staff member is only Active or Inactive (stored as SUSPENDED); students keep their four statuses. */
const statusLabel = (m: { role: CourseRole; status: EnrolStatus }) => (m.role !== 'STUDENT' && m.status === 'SUSPENDED' ? 'Inactive' : ENROL_STATUS[m.status].label);
const groupOf = (p: Person) => [p.batch, p.section ? `Sec ${p.section}` : null].filter(Boolean).join(' · ');

export function CoursePeople({ courseId, courseTitle }: { courseId: string; courseTitle: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const q = useQuery({
    queryKey: ['lms', 'people', courseId],
    queryFn: () => api.get<PeopleData>(`/lms/courses/${courseId}/people`),
  });
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [roles, setRoles] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [depts, setDepts] = useState<string[]>([]);
  const [batches, setBatches] = useState<string[]>([]);
  const [secs, setSecs] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<Member | null>(null);
  const [roleOf, setRoleOf] = useState<Member | null>(null);
  const [changing, setChanging] = useState<{
    ids: string[];
    names: string;
    status?: EnrolStatus;
    note?: string | null;
  } | null>(null);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['lms', 'people', courseId] });
    void qc.invalidateQueries({ queryKey: ['lms', 'course', courseId] });
    void qc.invalidateQueries({ queryKey: ['lms', 'enrolment'] });
    void qc.invalidateQueries({ queryKey: ['lms', 'attendance', courseId] });
  };
  const fail = (e: unknown) => toast({ message: (e as Error).message, tone: 'error' });
  const role = useMutation({
    mutationFn: (v: { userId: string; role: CourseRole }) =>
      api.patch(`/lms/courses/${courseId}/people/${v.userId}`, {
        role: v.role,
      }),
    onSuccess: () => (toast({ message: 'Role changed' }), refresh()),
    onError: fail,
  });
  // The Status column's switch: active ↔ suspended, as LMS's roster switch does.
  const flip = useMutation({
    mutationFn: (v: { userId: string; status: EnrolStatus }) =>
      api.post<{ changed: number }>(`/lms/courses/${courseId}/people/status`, {
        userIds: [v.userId],
        status: v.status,
        note: null,
      }),
    onSuccess: refresh,
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (userIds: string[]) =>
      api.post<{ removed: number }>(`/lms/courses/${courseId}/people/remove`, {
        userIds,
      }),
    onSuccess: (r) => (
      toast({
        message: r.removed === 1 ? 'Taken off the course' : `${r.removed} people taken off the course`,
      }),
      setPicked(new Set()),
      refresh()
    ),
    onError: fail,
  });
  const sync = useMutation({
    mutationFn: (id: string) => api.post<{ added: number }>(`/lms/courses/${courseId}/rules/${id}/sync`),
    onSuccess: (r) => (
      toast({
        message: r.added ? `${r.added} new ${r.added === 1 ? 'person' : 'people'} added` : 'Everyone is in already',
      }),
      refresh()
    ),
    onError: fail,
  });
  const dropRule = useMutation({
    mutationFn: (v: { id: string; people: boolean }) => api.del<{ removed: number }>(`/lms/courses/${courseId}/rules/${v.id}?people=${v.people}`),
    onSuccess: (r) => (
      toast({
        message: r.removed ? `Removed, with ${r.removed} people` : 'Bulk enrolment removed — its people stay',
      }),
      refresh()
    ),
    onError: fail,
  });
  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonLines rows={6} />;
  const { can, items, rules } = q.data;

  // Staff first, then students; each by name.
  const all = [...items].sort((a, b) => Number(a.role === 'STUDENT') - Number(b.role === 'STUDENT') || a.user.name.localeCompare(b.user.name));
  const count = (pick: (m: Member) => string | null | undefined) => {
    const n = new Map<string, number>();
    for (const m of all) {
      const v = pick(m);
      if (v) n.set(v, (n.get(v) ?? 0) + 1);
    }
    return n;
  };
  const opts = (n: Map<string, number>, label: (v: string) => string = (v) => v, order?: string[]) => (order ? order.filter((v) => n.has(v)) : [...n.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))).map((v) => ({ value: v, label: label(v), count: n.get(v) }));
  const roleOpts = opts(
    count((m) => m.role),
    (v) => ROLE[v as CourseRole].label,
    ROLES,
  );
  const statusOpts = opts(
    count((m) => m.status),
    (v) => ENROL_STATUS[v as EnrolStatus].label,
    [...ENROL_STATUSES],
  );
  const deptOpts = opts(count((m) => m.user.department));
  const batchOpts = opts(count((m) => m.user.batch));
  const secOpts = opts(
    count((m) => m.user.section),
    (v) => `Section ${v}`,
  );
  const filtered = !!(search.trim() || roles.length || statuses.length || depts.length || batches.length || secs.length);
  const clear = () => (setSearch(''), setRoles([]), setStatuses([]), setDepts([]), setBatches([]), setSecs([]), setPage(1));
  const on =
    <T,>(set: (v: T) => void) =>
    (v: T) => (set(v), setPage(1));

  // Search reads every column shown, as LMS's roster search does.
  const t = search.trim().toLowerCase();
  const rows = all.filter(
    (m) =>
      (!roles.length || roles.includes(m.role)) &&
      (!statuses.length || statuses.includes(m.status)) &&
      (!depts.length || depts.includes(m.user.department ?? '')) &&
      (!batches.length || batches.includes(m.user.batch ?? '')) &&
      (!secs.length || secs.includes(m.user.section ?? '')) &&
      (!t || [m.user.name, m.user.number, m.user.email, ROLE[m.role].label, statusLabel(m), m.user.designation, m.user.department, m.user.batch, m.user.section].some((x) => (x ?? '').toLowerCase().includes(t))),
  );
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pageCount);
  const shown = rows.slice((at - 1) * PAGE, at * PAGE);

  const canStatus = (m: Member) => can.enrol && m.role === 'STUDENT';
  // The Status column's switch: students and — for whoever may give their role — staff.
  const canFlip = (m: Member) => canStatus(m) || (can.enrol && m.role !== 'STUDENT' && can.give.includes(m.role));
  const canRemove = (m: Member) => can.unenrol && can.remove.includes(m.role);
  const canRole = (m: Member) => can.enrol && can.give.includes(m.role) && m.user.kind !== 'STUDENT' && can.give.some((r) => r !== m.role && r !== 'STUDENT');
  const selectable = (m: Member) => canStatus(m) || canRemove(m);
  const anySelectable = all.some(selectable);
  const pickable = rows.filter(selectable).map((m) => m.user.id);
  const allPicked = pickable.length > 0 && pickable.every((id) => picked.has(id));
  const somePicked = pickable.some((id) => picked.has(id));
  const toggle = (id: string, yes: boolean) => setPicked((x) => (yes ? new Set(x).add(id) : new Set([...x].filter((y) => y !== id))));
  const pickedMembers = all.filter((m) => picked.has(m.user.id));
  const pickedStudents = pickedMembers.filter(canStatus);
  const pickedRemovable = pickedMembers.filter(canRemove);
  const takeOff = async (list: Member[]) => {
    const one = list.length === 1 ? list[0]! : null;
    if (
      await confirm({
        title: one ? `Take ${one.user.name} off ${courseTitle}?` : `Take ${list.length} people off ${courseTitle}?`,
        body: 'Their handed-in work, marks and attendance are kept. To keep them on the record as having left, mark them dropped instead.',
        action: 'Take off',
      })
    )
      remove.mutate(list.map((m) => m.user.id));
  };
  const staffCount = all.filter((m) => m.role !== 'STUDENT').length;

  return (
    <div className="flex flex-col gap-3">
      <SectionHead
        title="People"
        right={
          can.enrol ? (
            <Button size="sm" variant="primary" icon="plus" onClick={() => setAdding(true)}>
              Enrol people
            </Button>
          ) : undefined
        }
      />
      {items.length > 0 && (
        <div className="grid grid-cols-4 gap-3 max-[720px]:grid-cols-2">
          {[
            ['Everyone', all.length],
            ['Staff', staffCount],
            ['Students', all.length - staffCount],
            ['Active students', all.filter((m) => m.role === 'STUDENT' && m.status === 'ACTIVE').length],
          ].map(([label, n]) => (
            <div key={label} className="flex flex-col gap-0.5 rounded-12 border border-hairline bg-white px-4 py-3">
              <span className="text-12 font-medium text-ink-3">{label}</span>
              <span className="num text-20 font-semibold text-ink">{n}</span>
            </div>
          ))}
        </div>
      )}
      {rules.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-12 font-medium text-ink-3">Bulk enrolments</h3>
          <ul className="flex flex-col divide-y divide-line-soft rounded-12 border border-hairline bg-white">
            {rules.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2">
                <Icon name="tree" size={14} className="text-ink-4" />
                <span className="min-w-0 flex-1 truncate text-13 text-ink">
                  {r.label} <span className="text-ink-3">as {ROLE[r.role].label.toLowerCase()}s</span>
                </span>
                <span className="num text-12 text-ink-3">
                  {r.count} added · synced {fmt.day(r.syncedAt)}
                </span>
                {can.enrol && (
                  <Button size="sm" loading={sync.isPending && sync.variables === r.id} onClick={() => sync.mutate(r.id)} title="Add whoever joined this group since">
                    Sync
                  </Button>
                )}
                {can.enrol && (
                  <Menu
                    align="right"
                    trigger={({ toggle: open }) => (
                      <Button size="icon" variant="ghost" aria-label="More" onClick={open}>
                        <Icon name="dots" size={14} />
                      </Button>
                    )}
                  >
                    {(close) => (
                      <>
                        <MenuItem icon="x" onClick={() => (close(), dropRule.mutate({ id: r.id, people: false }))}>
                          Stop syncing (keep its people)
                        </MenuItem>
                        {can.unenrol && can.remove.includes(r.role) && (
                          <MenuItem
                            icon="trash"
                            danger
                            onClick={async () => {
                              close();
                              if (
                                await confirm({
                                  title: `Take off everyone ${r.label} added?`,
                                  body: `${r.count} ${r.count === 1 ? 'person leaves' : 'people leave'} the course; their work and marks are kept.`,
                                  action: 'Take off',
                                })
                              )
                                dropRule.mutate({ id: r.id, people: true });
                            }}
                          >
                            Remove with its people
                          </MenuItem>
                        )}
                      </>
                    )}
                  </Menu>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!items.length ? (
        <EmptyState
          compact
          title="Nobody enrolled yet"
          actions={
            can.enrol ? (
              <Button variant="primary" icon="plus" onClick={() => setAdding(true)}>
                Enrol people
              </Button>
            ) : undefined
          }
        >
          Enrol the teacher, then the students — a whole batch or department at a time, or one by one.
        </EmptyState>
      ) : (
        <div className="flex flex-col rounded-12 border border-hairline bg-white">
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <SearchInput value={search} onChange={on(setSearch)} label="Search people" placeholder="Search name, user ID, email, role, status, batch…" className="h-8 min-w-[220px] flex-1" />
            <div className="w-[150px] max-[600px]:w-full">
              <MultiSelect icon="person" label="Role" allLabel="All roles" options={roleOpts} value={roles} onChange={on(setRoles)} panelWidth={220} />
            </div>
            <div className="w-[160px] max-[600px]:w-full">
              <MultiSelect icon="check" label="Status" allLabel="All statuses" options={statusOpts} value={statuses} onChange={on(setStatuses)} panelWidth={220} />
            </div>
            {deptOpts.length > 0 && (
              <div className="w-[170px] max-[600px]:w-full">
                <MultiSelect icon="building" label="Department" allLabel="All departments" options={deptOpts} value={depts} onChange={on(setDepts)} searchable panelWidth={280} />
              </div>
            )}
            {batchOpts.length > 0 && (
              <div className="w-[150px] max-[600px]:w-full">
                <MultiSelect icon="calendar" label="Batch" allLabel="All batches" options={batchOpts} value={batches} onChange={on(setBatches)} panelWidth={240} />
              </div>
            )}
            {secOpts.length > 0 && (
              <div className="w-[150px] max-[600px]:w-full">
                <MultiSelect icon="layers" label="Section" allLabel="All sections" options={secOpts} value={secs} onChange={on(setSecs)} panelWidth={200} />
              </div>
            )}
            {filtered && (
              <button type="button" onClick={clear} className="text-12 font-medium text-link underline-offset-2 hover:underline">
                Clear filters
              </button>
            )}
            <span className="num ml-auto whitespace-nowrap text-13 text-ink-3">{filtered ? `${rows.length} of ${all.length} people` : fmt.plural(all.length, 'person', 'people')}</span>
          </div>
          <div role="table" aria-label="People in the course" className="overflow-x-auto">
            <div className="min-w-[1100px]">
              <div role="row" className={cx(ROSTER_COLS, 'h-[36px] border-b border-line bg-subtle px-4 text-115 font-medium text-group')}>
                <span role="columnheader">
                  {anySelectable && <Checkbox label="Select everyone shown" checked={allPicked} indeterminate={!allPicked && somePicked} disabled={!pickable.length} onChange={(v) => setPicked(v ? new Set([...picked, ...pickable]) : new Set([...picked].filter((id) => !pickable.includes(id))))} />}
                </span>
                <span role="columnheader">User ID</span>
                <span role="columnheader">Name</span>
                <span role="columnheader">Email</span>
                <span role="columnheader">Role</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Enrolled on</span>
                <span role="columnheader">Batch · Section</span>
                <span role="columnheader" className="text-right">
                  Actions
                </span>
              </div>
              {shown.map((m) => {
                const sel = picked.has(m.user.id);
                const gone = m.status === 'DROPPED';
                return (
                  <div key={m.id} role="row" className={cx(ROSTER_COLS, 'min-h-[52px] border-b border-line-soft px-4 py-2 last:border-b-0', sel ? 'bg-accent-sel' : 'hover:bg-hover')}>
                    <span role="cell">{selectable(m) && <Checkbox label={`Select ${m.user.name}`} checked={sel} onChange={(v) => toggle(m.user.id, v)} />}</span>
                    <span role="cell" className="mono truncate text-12 font-medium text-ink-2">
                      {m.user.number || '—'}
                    </span>
                    <button type="button" role="cell" onClick={() => setViewing(m)} className={cx('flex min-w-0 items-center gap-2.5 text-left', gone && 'opacity-55')}>
                      <Avatar initials={fmt.initials(m.user.name)} size={28} tone={m.role === 'STUDENT' ? 'neutral' : 'accent'} />
                      <span className="flex min-w-0 flex-col leading-tight">
                        <b className="truncate text-13 font-semibold text-ink underline-offset-2 hover:underline">{m.user.name}</b>
                        {(m.user.designation || m.user.department) && <span className="truncate text-12 text-ink-3">{[m.user.designation, m.user.department].filter(Boolean).join(' · ')}</span>}
                      </span>
                    </button>
                    <a role="cell" href={`mailto:${m.user.email}`} className="flex min-w-0 items-center gap-1.5 text-13 text-ink-2 hover:text-link" title={m.user.email}>
                      <Icon name="mail" size={13} className="shrink-0 text-ink-4" />
                      <span className="truncate">{m.user.email}</span>
                    </a>
                    <span role="cell">
                      <span className={cx('inline-flex h-6 items-center rounded-full px-2 text-12 font-medium', ROLE_TONE[m.role])}>{ROLE[m.role].label}</span>
                    </span>
                    <span role="cell" className="flex min-w-0 items-center gap-2" title={m.statusNote ?? undefined}>
                      {canFlip(m) && (m.status === 'ACTIVE' || m.status === 'SUSPENDED') ? (
                        <>
                          <Toggle
                            checked={m.status === 'ACTIVE'}
                            disabled={flip.isPending && flip.variables?.userId === m.user.id}
                            label={`${m.status === 'ACTIVE' ? (m.role === 'STUDENT' ? 'Suspend' : 'Make inactive') : 'Make active'} ${m.user.name}`}
                            onChange={(v) =>
                              flip.mutate({
                                userId: m.user.id,
                                status: v ? 'ACTIVE' : 'SUSPENDED',
                              })
                            }
                          />
                          <span className={cx('text-12 font-medium', m.status === 'ACTIVE' ? 'text-accent-ink' : 'text-warn-text')}>{statusLabel(m)}</span>
                        </>
                      ) : (
                        <span className={cx('inline-flex h-6 items-center rounded-full px-2 text-12 font-medium', ENROL_STATUS[m.status].tone)}>{statusLabel(m)}</span>
                      )}
                    </span>
                    <span role="cell" className="num whitespace-nowrap text-13 text-ink-2" title={new Date(m.addedAt).toLocaleString('en-IN')}>
                      {fmt.day(m.addedAt)}
                    </span>
                    <span role="cell" className="flex min-w-0 items-center gap-1.5">
                      {groupOf(m.user) ? <span className="truncate text-13 text-ink-2">{groupOf(m.user)}</span> : <span className="text-13 text-ink-4">—</span>}
                      {m.ruleId && <span className="shrink-0 rounded-full bg-shell px-1.5 text-11 text-ink-3">bulk</span>}
                    </span>
                    <span role="cell" className="flex items-center justify-end gap-0.5">
                      <Button size="icon" variant="ghost" aria-label={`View ${m.user.name}`} title="View details" onClick={() => setViewing(m)}>
                        <Icon name="eye" size={14} />
                      </Button>
                      {(canStatus(m) || canRole(m)) && (
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`Enrolment settings for ${m.user.name}`}
                          title="Enrolment settings"
                          onClick={() =>
                            canStatus(m)
                              ? setChanging({
                                  ids: [m.user.id],
                                  names: m.user.name,
                                  status: m.status,
                                  note: m.statusNote,
                                })
                              : setRoleOf(m)
                          }
                        >
                          <Icon name="edit" size={14} />
                        </Button>
                      )}
                      {canRemove(m) && (
                        <Button size="icon" variant="ghost" aria-label={`Take ${m.user.name} off`} title="Take off the course" onClick={() => void takeOff([m])} className="text-danger hover:text-danger">
                          <Icon name="trash" size={14} />
                        </Button>
                      )}
                    </span>
                  </div>
                );
              })}
              {!rows.length && (
                <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
                  <span className="text-13 text-ink-3">Nobody matches.</span>
                  <Button size="sm" onClick={clear}>
                    Clear filters
                  </Button>
                </div>
              )}
            </div>
          </div>
          {rows.length > PAGE && (
            <div className="border-t border-line">
              <Pager page={at} pageCount={pageCount} total={rows.length} shown={shown.length} from={(at - 1) * PAGE + 1} onPage={setPage} />
            </div>
          )}
        </div>
      )}
      <BulkBar count={pickedMembers.length} onClear={() => setPicked(new Set())} noun={pickedMembers.length === 1 ? 'person selected' : 'people selected'}>
        {pickedStudents.length > 0 && (
          <BulkButton
            icon="tag"
            onClick={() =>
              setChanging({
                ids: pickedStudents.map((m) => m.user.id),
                names: pickedStudents.length === 1 ? pickedStudents[0]!.user.name : `${pickedStudents.length} students`,
              })
            }
          >
            Set status
          </BulkButton>
        )}
        {pickedRemovable.length > 0 && (
          <BulkButton icon="trash" danger onClick={() => void takeOff(pickedRemovable)}>
            Take off
          </BulkButton>
        )}
      </BulkBar>
      {viewing && <PersonDialog m={viewing} rule={rules.find((r) => r.id === viewing.ruleId)?.label ?? null} onClose={() => setViewing(null)} />}
      {roleOf && <RoleDialog m={roleOf} give={can.give.filter((r) => r !== 'STUDENT')} saving={role.isPending} onClose={() => setRoleOf(null)} onSave={(r) => role.mutate({ userId: roleOf.user.id, role: r }, { onSuccess: () => setRoleOf(null) })} />}
      {changing && <StatusDialog courseId={courseId} {...changing} onClose={() => setChanging(null)} onDone={() => (setPicked(new Set()), refresh())} />}
      {adding && <EnrolDrawer courseId={courseId} courseTitle={courseTitle} give={can.give} onClose={() => setAdding(false)} onDone={refresh} />}
    </div>
  );
}

/** One person's enrolment and details (the roster's eye button). */
function PersonDialog({ m, rule, onClose }: { m: Member; rule: string | null; onClose: () => void }) {
  const u = m.user;
  const rows: Array<[string, ReactNode]> = [
    ['User ID', u.number ? <span className="mono">{u.number}</span> : null],
    ['Email', u.email],
    ['Role', ROLE[m.role].label],
    ['Status', `${statusLabel(m)}${m.status !== 'ACTIVE' && m.statusAt ? ` since ${fmt.day(m.statusAt)}` : ''}`],
    ['Note', m.statusNote],
    ['Enrolled on', fmt.day(m.addedAt)],
    ['Enrolled by', rule ? `Bulk — ${rule}` : 'By name'],
    ['Designation', u.designation],
    ['Department', u.department],
    ['Batch', u.batch],
    ['Section', u.section],
  ];
  return (
    <Dialog open onClose={onClose} width={520} title={u.name} footer={<Button onClick={onClose}>Close</Button>}>
      <div className="flex items-center gap-3">
        <Avatar initials={fmt.initials(u.name)} size={44} tone={m.role === 'STUDENT' ? 'neutral' : 'accent'} />
        <span className="flex min-w-0 flex-col gap-1">
          <b className="truncate text-15 font-semibold text-ink">{u.name}</b>
          <span className="flex flex-wrap gap-1.5">
            <span className={cx('inline-flex h-6 items-center rounded-full px-2 text-12 font-medium', ROLE_TONE[m.role])}>{ROLE[m.role].label}</span>
            <span className={cx('inline-flex h-6 items-center rounded-full px-2 text-12 font-medium', ENROL_STATUS[m.status].tone)}>{statusLabel(m)}</span>
          </span>
        </span>
      </div>
      <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-12 border border-hairline bg-subtle px-4 py-3 text-13">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <Fragment key={k}>
              <dt className="text-ink-3">{k}</dt>
              <dd className="min-w-0 break-words text-ink">{v}</dd>
            </Fragment>
          ))}
      </dl>
    </Dialog>
  );
}

/** A staff member's course role (the roster's settings button on staff). */
function RoleDialog({ m, give, saving, onClose, onSave }: { m: Member; give: CourseRole[]; saving: boolean; onClose: () => void; onSave: (r: CourseRole) => void }) {
  const [r, setR] = useState<CourseRole>(m.role);
  return (
    <Dialog
      open
      onClose={onClose}
      width={460}
      title={`Role of ${m.user.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={r === m.role} loading={saving} onClick={() => onSave(r)}>
            Save role
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Course role" className="flex flex-col gap-1.5">
        {give.map((x) => (
          <button key={x} type="button" role="radio" aria-checked={r === x} onClick={() => setR(x)} className={cx('flex items-start gap-3 rounded-8 border px-3 py-2 text-left', r === x ? 'border-accent bg-accent-row' : 'border-card hover:border-check')}>
            <span className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px]', r === x ? 'border-accent' : 'border-check')}>{r === x && <span className="h-2 w-2 rounded-full bg-accent" />}</span>
            <span className="flex min-w-0 flex-col">
              <span className="text-13 font-medium text-ink">{ROLE[x].label}</span>
              <span className="text-12 text-ink-3">{ROLE[x].hint}</span>
            </span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

/** People listed to tick in the Enrol drawer — LMS's picker table: user ID, name, email, department, batch, in the course or not; 25 a page. */
function PickTable({ rows, loading, isOn, onTick, onTickAll, toolbar, label }: { rows: Array<Person & { enrolled: boolean }>; loading?: boolean; isOn: (id: string) => boolean; onTick: (p: Person, on: boolean) => void; onTickAll: (on: boolean) => void; toolbar?: ReactNode; label: string }) {
  const [page, setPage] = useState(1);
  const per = 25;
  const pageCount = Math.max(1, Math.ceil(rows.length / per));
  const at = Math.min(page, pageCount);
  const shown = rows.slice((at - 1) * per, at * per);
  const fresh = rows.filter((p) => !p.enrolled);
  const allOn = fresh.length > 0 && fresh.every((p) => isOn(p.id));
  const someOn = fresh.some((p) => isOn(p.id));
  const cols = 'grid grid-cols-[20px_minmax(90px,.7fr)_minmax(160px,1.3fr)_minmax(160px,1.3fr)_minmax(110px,1fr)_minmax(110px,.9fr)_104px] items-center gap-3';
  return (
    <div className="flex shrink-0 flex-col rounded-12 border border-hairline bg-white">
      {toolbar && <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5">{toolbar}</div>}
      <div role="table" aria-label={label} className="overflow-x-auto">
        <div className="min-w-[860px]">
          <div role="row" className={cx(cols, 'h-[36px] border-b border-line bg-subtle px-3 text-115 font-medium text-group')}>
            <span role="columnheader">
              <Checkbox label="Tick everyone listed" checked={allOn} indeterminate={!allOn && someOn} disabled={!fresh.length} onChange={onTickAll} />
            </span>
            <span role="columnheader">User ID</span>
            <span role="columnheader">Name</span>
            <span role="columnheader">Email</span>
            <span role="columnheader">Department</span>
            <span role="columnheader">Batch · Section</span>
            <span role="columnheader">Status</span>
          </div>
          {shown.map((p) => {
            const on = !p.enrolled && isOn(p.id);
            return (
              <label key={p.id} role="row" className={cx(cols, 'min-h-[44px] border-b border-line-soft px-3 py-1.5 last:border-b-0', p.enrolled ? 'cursor-default opacity-60' : 'cursor-pointer', on ? 'bg-accent-sel' : !p.enrolled && 'hover:bg-hover')}>
                <span role="cell">
                  <Checkbox label={`Tick ${p.name}`} checked={on || p.enrolled} disabled={p.enrolled} onChange={(v) => onTick(p, v)} />
                </span>
                <span role="cell" className="mono truncate text-12 font-medium text-ink-2">
                  {p.number || '—'}
                </span>
                <span role="cell" className="flex min-w-0 items-center gap-2">
                  <Avatar initials={fmt.initials(p.name)} size={24} tone={p.kind === 'STUDENT' ? 'neutral' : 'accent'} />
                  <span className="flex min-w-0 flex-col leading-tight">
                    <b className="truncate text-13 font-medium text-ink">{p.name}</b>
                    {p.designation && <span className="truncate text-12 text-ink-3">{p.designation}</span>}
                  </span>
                </span>
                <span role="cell" className="truncate text-13 text-ink-2" title={p.email}>
                  {p.email}
                </span>
                <span role="cell" className="truncate text-13 text-ink-2">
                  {p.department || '—'}
                </span>
                <span role="cell" className="truncate text-13 text-ink-2">
                  {groupOf(p) || '—'}
                </span>
                <span role="cell">
                  <span className={cx('inline-flex h-6 items-center rounded-full px-2 text-12 font-medium', p.enrolled ? 'bg-accent-row text-accent-ink' : on ? 'bg-accent-wash text-accent' : 'bg-shell text-ink-3')}>{p.enrolled ? 'In the course' : on ? 'To enrol' : 'Not enrolled'}</span>
                </span>
              </label>
            );
          })}
          {loading ? (
            <div className="px-3 py-3">
              <SkeletonLines rows={5} />
            </div>
          ) : (
            !rows.length && <p className="px-3 py-8 text-center text-13 text-ink-3">Nobody matches.</p>
          )}
        </div>
      </div>
      {rows.length > per && (
        <div className="border-t border-line">
          <Pager page={at} pageCount={pageCount} total={rows.length} shown={shown.length} from={(at - 1) * per + 1} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

/** Set one or more students' status, with a note. */
function StatusDialog({ courseId, ids, names, status: start, note: startNote, onClose, onDone }: { courseId: string; ids: string[]; names: string; status?: EnrolStatus; note?: string | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<EnrolStatus | null>(start ?? null);
  const [note, setNote] = useState(startNote ?? '');
  const save = useMutation({
    mutationFn: () =>
      api.post<{ changed: number }>(`/lms/courses/${courseId}/people/status`, {
        userIds: ids,
        status,
        note: note.trim() || null,
      }),
    onSuccess: (r) => {
      toast({
        message: `${r.changed === 1 ? names : `${r.changed} students`} marked ${ENROL_STATUS[status!].label.toLowerCase()}`,
      });
      onDone();
      onClose();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      width={520}
      title={`Status of ${names}`}
      description="Changes what they can do in this course. Their work, marks and attendance stay whatever the status."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!status} loading={save.isPending} onClick={() => save.mutate()}>
            Save status
          </Button>
        </>
      }
    >
      <div role="radiogroup" aria-label="Status" className="flex flex-col gap-1.5">
        {ENROL_STATUSES.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={status === s} onClick={() => setStatus(s)} className={cx('flex items-start gap-3 rounded-8 border px-3 py-2 text-left', status === s ? 'border-accent bg-accent-row' : 'border-card hover:border-check')}>
            <span className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px]', status === s ? 'border-accent' : 'border-check')}>{status === s && <span className="h-2 w-2 rounded-full bg-accent" />}</span>
            <span className="flex min-w-0 flex-col">
              <span className="text-13 font-medium text-ink">{ENROL_STATUS[s].label}</span>
              <span className="text-12 text-ink-3">{ENROL_STATUS[s].hint}</span>
            </span>
          </button>
        ))}
      </div>
      {status && status !== 'ACTIVE' && (
        <Field label="Note" optional>
          {(id) => <Textarea id={id} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder={status === 'SUSPENDED' ? 'Why, and until when' : status === 'DROPPED' ? 'Why they left' : 'Anything to remember'} />}
        </Field>
      )}
    </Dialog>
  );
}

/** Someone picked by name, and whether as a student or as staff (staff join in the role picked for staff). */
type Picked = Person & { as: 'STUDENT' | 'STAFF' };

/** A group to enrol; a degree / department only Dynamic fields names is kept by name (nobody is in it yet). */
type Group = {
  people: 'STUDENTS' | 'STAFF';
  role: CourseRole;
  degreeId: string;
  departmentId: string;
  degreeName: string;
  departmentName: string;
  batchId: string;
  sectionId: string;
};

function EnrolDrawer({ courseId, courseTitle, give, onClose, onDone }: { courseId: string; courseTitle: string; give: CourseRole[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const opts = useLmsOptions();
  const [mode, setMode] = useState<'bulk' | 'one'>('bulk');
  // One by one
  const [kind, setKind] = useState<'STUDENT' | 'STAFF'>('STUDENT');
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [dept, setDept] = useState('');
  const [batch, setBatch] = useState('');
  // Picks stay while switching between Students and Staff: students and staff can be enrolled together.
  const [picked, setPicked] = useState<Map<string, Picked>>(new Map());
  const [role, setRole] = useState<CourseRole>(() => give.find((r) => r !== 'STUDENT') ?? 'ASSISTANT');
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const found = useQuery({
    queryKey: ['lms', 'search', courseId, kind, debounced, dept, batch],
    queryFn: () =>
      api.get<{ items: Array<Person & { enrolled: boolean }>; total: number }>('/lms/people/search', {
        courseId,
        kind,
        q: debounced,
        departmentId: dept || undefined,
        batchId: (kind === 'STUDENT' && batch) || undefined,
      }),
    // A Dynamic-fields department (not in Academic Structure): nobody to search yet.
    enabled: mode === 'one' && !dept.startsWith('name:'),
  });
  // Bulk
  const [g, setG] = useState<Group>({
    people: 'STUDENTS',
    role: 'STUDENT',
    degreeId: '',
    departmentId: '',
    degreeName: '',
    departmentName: '',
    batchId: '',
    sectionId: '',
  });
  // A Dynamic-fields degree / department Academic Structure doesn't have: nobody to list yet.
  const namedPick = g.departmentName || (g.degreeName && !g.departmentId ? g.degreeName : '');
  const setGroup = (patch: Partial<Group>) => setG((x) => ({ ...x, ...patch }));
  const body = {
    people: g.people,
    role: g.people === 'STUDENTS' ? 'STUDENT' : g.role,
    degreeId: g.degreeId || null,
    departmentId: g.departmentId || null,
    batchId: g.people === 'STUDENTS' ? g.batchId || null : null,
    sectionId: g.people === 'STUDENTS' ? g.sectionId || null : null,
  };
  const ready = !!(body.degreeId || body.departmentId || body.batchId || body.sectionId);
  // The group's people, all ticked at first: everyone ticked joins as a bulk enrolment (kept, synced); some, as picked.
  const members = useQuery({
    queryKey: ['lms', 'bulk-members', courseId, body],
    queryFn: () =>
      api.post<{
        label: string;
        total: number;
        items: Array<Person & { enrolled: boolean }>;
      }>(`/lms/courses/${courseId}/people/bulk/members`, body),
    enabled: mode === 'bulk' && ready && !namedPick,
  });
  const groupKey = JSON.stringify(body);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [find, setFind] = useState('');
  useEffect(() => {
    setUnticked(new Set());
    setFind('');
  }, [groupKey]);
  const everyone = members.data?.items ?? [];
  const fresh = everyone.filter((p) => !p.enrolled);
  const pickedIds = fresh.filter((p) => !unticked.has(p.id)).map((p) => p.id);
  const already = everyone.length - fresh.length;
  const whole = unticked.size === 0;
  const ft = find.trim().toLowerCase();
  const shown = everyone.filter((p) => !ft || [p.name, p.number, p.email, p.department, p.batch].some((x) => (x ?? '').toLowerCase().includes(ft)) || (p.section ?? '').toLowerCase() === ft);
  const shownFresh = shown.filter((p) => !p.enrolled);
  const tickShown = (on: boolean) =>
    setUnticked((s) => {
      const n = new Set(s);
      for (const p of shownFresh)
        if (on) n.delete(p.id);
        else n.add(p.id);
      return n;
    });
  const tick = (id: string, on: boolean) =>
    setUnticked((s) => {
      const n = new Set(s);
      if (on) n.delete(id);
      else n.add(id);
      return n;
    });
  const o = opts.data;
  const depts = (o?.departments ?? []).filter((d) => !g.degreeId || d.degreeId === g.degreeId);
  const named = namedOnly(o, {
    degreeId: g.degreeId,
    degreeName: g.degreeName,
  });
  const namedAll = namedOnly(o);
  const batches = (o?.batches ?? []).filter((b) => b.status === 'ACTIVE' && (!g.degreeId || b.degreeId === g.degreeId));
  const sections = (o?.sections ?? []).filter((s) => (!g.departmentId || s.departmentId === g.departmentId) && (!g.batchId || s.batchId === g.batchId));
  const staffRoles = give.filter((r) => r !== 'STUDENT');

  const pickedStudents = [...picked.values()].filter((p) => p.as === 'STUDENT');
  const pickedStaff = [...picked.values()].filter((p) => p.as === 'STAFF');
  const addOne = useMutation({
    mutationFn: async () => {
      let added = 0;
      let changed = 0;
      for (const [ids, as] of [
        [pickedStudents.map((p) => p.id), 'STUDENT'],
        [pickedStaff.map((p) => p.id), role],
      ] as const) {
        if (!ids.length) continue;
        const r = await api.post<{ added: number; changed: number }>(`/lms/courses/${courseId}/people`, { userIds: ids, role: as });
        added += r.added;
        changed += r.changed;
      }
      return { added, changed };
    },
    onSuccess: (r) => {
      toast({
        message: `${r.added} enrolled${r.changed ? ` · ${r.changed} changed role` : ''}`,
      });
      onDone();
      onClose();
    },
    // The students may be in already when the staff fail: show what's there.
    onError: (e) => (toast({ message: (e as Error).message, tone: 'error' }), onDone()),
  });
  const pickedWords = [pickedStudents.length ? fmt.plural(pickedStudents.length, 'student') : null, pickedStaff.length ? `${pickedStaff.length} staff` : null].filter(Boolean).join(' · ');
  const enrolWord = !pickedStaff.length ? `as student${pickedStudents.length === 1 ? '' : 's'}` : !pickedStudents.length ? `as ${ROLE[role].label.toLowerCase()}${pickedStaff.length === 1 ? '' : 's'}` : '';
  const addBulk = useMutation({
    mutationFn: () => api.post<{ label: string; added: number }>(`/lms/courses/${courseId}/people/bulk`, body),
    onSuccess: (r) => {
      toast({ message: `${r.label}: ${r.added} enrolled` });
      onDone();
      onClose();
    },
    onError: (e) =>
      toast({
        message: e instanceof ApiError ? (Object.values(e.fieldErrors)[0] ?? e.message) : (e as Error).message,
        tone: 'error',
      }),
  });
  const addPicked = useMutation({
    mutationFn: () => api.post<{ added: number; changed: number }>(`/lms/courses/${courseId}/people`, { userIds: pickedIds, role: body.role }),
    onSuccess: (r) => {
      toast({ message: `${r.added} enrolled` });
      onDone();
      onClose();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });

  return (
    <Drawer
      open
      onClose={onClose}
      width={1080}
      title="Enrol people"
      subtitle={courseTitle}
      footer={
        mode === 'bulk' ? (
          <>
            <span className="mr-auto text-13 text-ink-3">{namedPick ? `Nobody in ${namedPick} yet` : members.data ? `${pickedIds.length} of ${fresh.length} picked${already ? ` · ${already} in already` : ''}` : ready ? '…' : 'Pick a group'}</span>
            <Button onClick={onClose}>Cancel</Button>
            {whole ? (
              <Button variant="primary" disabled={!members.data || !!namedPick} loading={addBulk.isPending} onClick={() => addBulk.mutate()}>
                {fresh.length ? `Enrol all ${pickedIds.length}` : 'Keep the group'}
              </Button>
            ) : (
              <Button variant="primary" disabled={!pickedIds.length} loading={addPicked.isPending} onClick={() => addPicked.mutate()}>
                Enrol {pickedIds.length} picked
              </Button>
            )}
          </>
        ) : (
          <>
            <span className="mr-auto text-13 text-ink-3">{picked.size ? `${pickedWords} picked` : 'Pick people'}</span>
            <Button onClick={onClose}>Cancel</Button>
            <Button variant="primary" disabled={!picked.size} loading={addOne.isPending} onClick={() => addOne.mutate()}>
              Enrol {picked.size || ''} {enrolWord}
            </Button>
          </>
        )
      }
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
        <Segmented<'bulk' | 'one'>
          label="How"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'bulk', label: 'By group' },
            { value: 'one', label: 'Search by name' },
          ]}
        />
        {mode === 'bulk' ? (
          <>
            <Segmented<'STUDENTS' | 'STAFF'>
              label="Who"
              size="sm"
              value={g.people}
              onChange={(v) =>
                setGroup({
                  people: v,
                  role: v === 'STUDENTS' ? 'STUDENT' : (staffRoles[0] ?? 'ASSISTANT'),
                  batchId: '',
                  sectionId: '',
                })
              }
              options={[
                { value: 'STUDENTS', label: 'Students' },
                {
                  value: 'STAFF',
                  label: 'Staff',
                  disabled: !staffRoles.length,
                },
              ]}
            />
            <div className="grid grid-cols-2 gap-3 max-[560px]:grid-cols-1">
              <Field label="Degree">
                {(id) => (
                  <Select
                    id={id}
                    value={g.degreeId || (g.degreeName ? `name:${g.degreeName}` : '')}
                    onChange={(e) => {
                      const v = e.target.value;
                      const byName = v.startsWith('name:') ? v.slice(5) : '';
                      setGroup({
                        degreeId: byName ? '' : v,
                        degreeName: byName,
                        departmentId: '',
                        departmentName: '',
                        batchId: '',
                        sectionId: '',
                      });
                    }}
                  >
                    <option value="">Any degree</option>
                    {(o?.degrees ?? []).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.shortName} — {d.name}
                      </option>
                    ))}
                    {named.degrees.map((n) => (
                      <option key={n} value={`name:${n}`}>
                        {n} (Dynamic fields)
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Department">
                {(id) => (
                  <Select
                    id={id}
                    value={g.departmentId || (g.departmentName ? `name:${g.departmentName}` : '')}
                    onChange={(e) => {
                      const v = e.target.value;
                      const byName = v.startsWith('name:') ? v.slice(5) : '';
                      setGroup({
                        departmentId: byName ? '' : v,
                        departmentName: byName,
                        sectionId: '',
                        ...(byName ? { batchId: '' } : {}),
                      });
                    }}
                  >
                    <option value="">Any department</option>
                    {!g.degreeName &&
                      depts.map((d) => (
                        <option key={d.id} value={d.id}>
                          {g.degreeId ? '' : `${o?.degrees.find((x) => x.id === d.degreeId)?.shortName ?? ''} `}
                          {d.code} — {d.name}
                        </option>
                      ))}
                    {named.departments.map((x) => (
                      <option key={x.name} value={`name:${x.name}`}>
                        {g.degreeId || g.degreeName ? '' : `${x.degree} `}
                        {x.name} (Dynamic fields)
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {g.people === 'STUDENTS' ? (
                <>
                  <Field label="Batch">
                    {(id) => (
                      <Select id={id} value={g.batchId} onChange={(e) => setGroup({ batchId: e.target.value, sectionId: '' })} disabled={!!namedPick}>
                        <option value="">{namedPick ? 'No batches yet' : 'Any batch'}</option>
                        {batches.map((b) => (
                          <option key={b.id} value={b.id}>
                            {g.degreeId ? '' : `${o?.degrees.find((x) => x.id === b.degreeId)?.shortName ?? ''} `}
                            {b.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                  <Field label="Section">
                    {(id) => (
                      <Select id={id} value={g.sectionId} onChange={(e) => setGroup({ sectionId: e.target.value })} disabled={!g.departmentId && !g.batchId}>
                        <option value="">{g.departmentId || g.batchId ? 'Every section' : 'Pick a department or batch first'}</option>
                        {sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            Section {s.name} · sem {s.semester}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                </>
              ) : (
                <Field label="Course role">
                  {(id) => (
                    <Select id={id} value={g.role} onChange={(e) => setGroup({ role: e.target.value as CourseRole })}>
                      {staffRoles.map((r) => (
                        <option key={r} value={r}>
                          {ROLE[r].label} — {ROLE[r].hint}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
            </div>
            {namedPick ? (
              <Notice tone="info">
                <b className="font-medium">Nobody is in {namedPick} yet.</b> {g.people === 'STUDENTS' ? 'Students' : 'Staff'} show here to enrol once they’re added in People with {namedPick}.
              </Notice>
            ) : !ready ? (
              <p className="rounded-10 border border-dashed border-card px-4 py-6 text-center text-13 text-ink-3">Pick a degree, department, batch or section — its {g.people === 'STUDENTS' ? 'students' : 'staff'} show here to tick.</p>
            ) : members.isError ? (
              <Notice tone="danger">{(members.error as Error).message}</Notice>
            ) : !members.data ? (
              <SkeletonLines rows={6} />
            ) : (
              <>
                <Notice tone={whole ? 'ok' : 'info'}>
                  <b className="font-medium">{members.data.label}</b> — {fmt.plural(members.data.total, 'person', 'people')}
                  {already ? `, ${already} in the course already` : ''}.{' '}
                  {whole
                    ? `${fresh.length ? `All ${fresh.length} will be enrolled, and the` : 'The'} group is kept on the course — Sync adds whoever joins it later.`
                    : `Only the ${pickedIds.length} ticked will be enrolled — the group isn’t kept, so Sync won’t add late joiners. Tick everyone to keep it.`}
                </Notice>
                {!everyone.length ? (
                  <p className="py-6 text-center text-13 text-ink-3">Nobody in this group.</p>
                ) : (
                  <>
                    <PickTable
                      key={groupKey}
                      label="The group's people"
                      rows={shown}
                      isOn={(id) => !unticked.has(id)}
                      onTick={(p, v) => tick(p.id, v)}
                      onTickAll={tickShown}
                      toolbar={
                        <>
                          <SearchInput value={find} onChange={setFind} label="Search the group" placeholder={g.people === 'STUDENTS' ? 'Search name, roll number, email, section…' : 'Search name, employee ID, email…'} className="h-8 min-w-[220px] flex-1" />
                          <span className="num whitespace-nowrap text-13 text-ink-3">{ft ? `${shown.length} of ${everyone.length}` : fmt.plural(everyone.length, 'person', 'people')}</span>
                        </>
                      }
                    />
                    {members.data.total > everyone.length && (
                      <p className="text-12 text-ink-4">
                        Showing the first {everyone.length} of {members.data.total} — narrow the group to pick from everyone.
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Segmented<'STUDENT' | 'STAFF'>
                label="Who"
                size="sm"
                value={kind}
                onChange={(v) => (setKind(v), setBatch(''))}
                options={[
                  { value: 'STUDENT', label: 'Students' },
                  {
                    value: 'STAFF',
                    label: 'Staff',
                    disabled: !staffRoles.length,
                  },
                ]}
              />
              {kind === 'STAFF' && (
                <Select aria-label="Course role" value={role} onChange={(e) => setRole(e.target.value as CourseRole)} className="w-[150px]">
                  {staffRoles.map((r) => (
                    <option key={r} value={r}>
                      as {ROLE[r].label.toLowerCase()}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            {picked.size > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-12 border border-hairline bg-accent-row px-3 py-2">
                <span className="mr-1 text-12 font-medium text-accent-ink">Picked</span>
                {[...picked.values()].map((p) => (
                  <span key={p.id} className="inline-flex items-center gap-1 rounded-full border border-card bg-white py-0.5 pl-2.5 pr-1 text-12 text-ink">
                    {p.name}
                    <span className="text-ink-4">· {p.as === 'STUDENT' ? 'student' : ROLE[role].label.toLowerCase()}</span>
                    <button
                      type="button"
                      aria-label={`Unpick ${p.name}`}
                      onClick={() =>
                        setPicked((m) => {
                          const n = new Map(m);
                          n.delete(p.id);
                          return n;
                        })
                      }
                      className="flex h-5 w-5 items-center justify-center rounded-full text-ink-4 hover:bg-shell hover:text-ink"
                    >
                      <Icon name="x" size={11} />
                    </button>
                  </span>
                ))}
                <button type="button" onClick={() => setPicked(new Map())} className="ml-1 text-12 text-ink-3 underline hover:text-ink">
                  Clear
                </button>
              </div>
            )}
            {found.isError ? (
              <ErrorState message={(found.error as Error).message} />
            ) : (
              <PickTable
                key={`${kind}|${debounced}|${dept}|${batch}`}
                label="People to enrol"
                rows={dept.startsWith('name:') ? [] : (found.data?.items ?? [])}
                loading={!dept.startsWith('name:') && !found.data}
                isOn={(id) => picked.has(id)}
                onTick={(p, v) =>
                  setPicked((m) => {
                    const n = new Map(m);
                    if (v) n.set(p.id, { ...p, as: kind });
                    else n.delete(p.id);
                    return n;
                  })
                }
                onTickAll={(v) =>
                  setPicked((m) => {
                    const n = new Map(m);
                    for (const p of found.data?.items ?? []) if (!p.enrolled) v ? n.set(p.id, { ...p, as: kind }) : n.delete(p.id);
                    return n;
                  })
                }
                toolbar={
                  <>
                    <SearchInput value={q} onChange={setQ} label="Search people" placeholder={kind === 'STUDENT' ? 'Search name, roll number or email…' : 'Search name, employee ID or email…'} className="h-8 min-w-[220px] flex-1" autoFocus />
                    <Select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)} className="h-8 w-[180px]">
                      <option value="">All departments</option>
                      {(o?.departments ?? []).map((d) => (
                        <option key={d.id} value={d.id}>
                          {o?.degrees.find((x) => x.id === d.degreeId)?.shortName ?? ''} {d.code}
                        </option>
                      ))}
                      {namedAll.departments.map((x) => (
                        <option key={x.name} value={`name:${x.name}`}>
                          {x.degree} {x.name}
                        </option>
                      ))}
                    </Select>
                    {kind === 'STUDENT' && (
                      <Select aria-label="Batch" value={batch} onChange={(e) => setBatch(e.target.value)} className="h-8 w-[160px]">
                        <option value="">All batches</option>
                        {(o?.batches ?? [])
                          .filter((b) => b.status === 'ACTIVE')
                          .map((b) => (
                            <option key={b.id} value={b.id}>
                              {o?.degrees.find((x) => x.id === b.degreeId)?.shortName ?? ''} {b.label}
                            </option>
                          ))}
                      </Select>
                    )}
                    <span className="num whitespace-nowrap text-13 text-ink-3">{found.data ? fmt.plural(found.data.total, 'person', 'people') : '…'}</span>
                  </>
                }
              />
            )}
            {dept.startsWith('name:') && <p className="text-12 text-ink-4">Nobody is in {dept.slice(5)} yet — people join it when they’re added in People with it.</p>}
            {found.data && found.data.total > found.data.items.length && (
              <p className="text-12 text-ink-4">
                Showing the first {found.data.items.length} of {found.data.total} — search or narrow by department or batch.
              </p>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}

/** The Enrol drawer for a course picked from LMS → Courses (asks the course which roles this person may give). */
export function EnrolForCourse({ course, onClose }: { course: { id: string; code: string; title: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['lms', 'people', course.id],
    queryFn: () => api.get<PeopleData>(`/lms/courses/${course.id}/people`),
  });
  if (!q.data) return null;
  return (
    <EnrolDrawer
      courseId={course.id}
      courseTitle={`${course.code} · ${course.title}`}
      give={q.data.can.give}
      onClose={onClose}
      // The courses' headcounts, and the course's own People tab.
      onDone={() => void qc.invalidateQueries({ queryKey: ['lms'] })}
    />
  );
}
