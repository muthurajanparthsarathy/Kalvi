'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, CreatedStamp, Dialog, Field, Input, MultiSelect, PrefixedInput, SearchSelect, Segmented, Select, Toggle, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { PersonDetail } from '@/lib/people';
import { usePeopleVia, viaPath } from '@/lib/peopleVia';
import { useCan, useMe, useTerm } from '@/lib/session';
import { isCurrentSection, type Structure } from '@/lib/structure';
import { PermissionPicker, type Overrides } from './PermissionPicker';
import type { Place } from '@/components/structure/Places';

type Kind = 'STUDENT' | 'FACULTY' | 'STAFF';
type Form = {
  kind: Kind;
  rollNumber: string;
  employeeId: string;
  name: string;
  initial: string;
  gender: 'FEMALE' | 'MALE' | 'OTHER' | '';
  designation: string;
  /** Staff: full time or part time. */
  employment: 'FULL_TIME' | 'PART_TIME' | '';
  /** Hall tasks this person can do (thing codes) — pre-fills the hall support-team picker. Staff/faculty only. */
  hallThings: string[];
  email: string;
  mobile: string;
  sendInvite: boolean;
  degreeId: string;
  departmentId: string;
  sectionId: string;
  admissionYear: string;
  batchYear: string;
  modules: Record<string, boolean>;
  /** Their roles, by category: each row a category and one or more of its roles (a person can have several of each). */
  rows: Array<{ category: string; roleIds: string[] }>;
  /** The plain Faculty / Non-teaching choice (shown when roles can't be listed) was made. */
  kindPicked: boolean;
  permissions: Overrides;
  /** Academic structure places (where their structure permissions apply) — none = their role's reach. */
  places: Place[];
};

type RoleOption = { id: string; key: string; name: string; group: string; users: number; waiting: boolean; personKind: Kind | null; moduleKey?: string | null; categories?: string[] };

/** Drafts were kept here once; the form now always opens empty (user, 2026-10-12), so old ones are cleared. */
const DRAFT_KEY = 'kalvi.addPerson.draft';
const isStudentRole = (r: { group: string; personKind: string | null }) => r.group === 'Students' || r.personKind === 'STUDENT';
/** Every field starts empty — nothing is chosen for the user. */
const EMPTY = (kind: Kind = 'STUDENT'): Form => ({
  kind,
  rollNumber: '',
  employeeId: '',
  name: '',
  initial: '',
  gender: '',
  designation: '',
  employment: '',
  hallThings: [],
  email: '',
  mobile: '',
  sendInvite: false,
  degreeId: '',
  departmentId: '',
  sectionId: '',
  admissionYear: '',
  batchYear: '',
  modules: {},
  rows: [{ category: '', roleIds: [] }],
  kindPicked: false,
  permissions: { grant: [], revoke: [] },
  places: [],
});

/**
 * Add a person — or edit one — in a single compact form. People → Students adds students; People → Staff adds
 * everyone else. From People it's their details only (roles are given in Roles & access); from a module's People page
 * (Hall booking → People …), or for someone who adds only their module's people, a role from that module is picked
 * too, then their permissions (step 2).
 */
export function AddPersonDrawer({
  open,
  onClose,
  editing,
  defaults,
  group = 'students',
}: {
  open: boolean;
  onClose: () => void;
  editing?: PersonDetail | null;
  defaults?: Partial<Form>;
  group?: 'students' | 'staff';
}) {
  const t = useTerm();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  // From a module's People page (Hall booking → People …): its People permissions, and only roles that work there.
  const via = usePeopleVia();
  const structure = useQuery({ queryKey: ['structure', ...(via ? [via] : [])], queryFn: () => api.get<Structure>('/structure', via ? { via } : undefined), enabled: open });
  const s = structure.data;
  const can = useCan();
  // Hall tasks (shown under Hall booking in Permissions) are offered only when this user manages halls.
  const hallEnabled = (me?.permissions ?? []).some((p) => p.startsWith('hall.'));
  // Dynamic fields → Role categories: the headings the role list is grouped by.
  const roleCats = useQuery({ queryKey: ['fields', 'role-categories'], queryFn: () => api.get<{ items: Array<{ key: string; name: string }> }>('/fields/role-categories'), enabled: open, staleTime: 30_000 });
  // People access through module roles (Hall Incharge …): the new person gets one of those modules' roles.
  const limited = !!via || !!me?.peopleCategories?.length;
  // People → Add staff / Add student: details only — no category, role or permissions.
  const detailsOnly = !limited;
  const rolesQ = useQuery({
    queryKey: ['roles', limited ? 'assignable' : 'list', via],
    queryFn: () => api.get<{ items: RoleOption[] }>(limited ? '/people/roles' : '/roles', via ? { via } : undefined),
    enabled: open && (limited || can('core.roles.view')),
  });
  // Only roles that can be held right now, for this tab (students or staff); extra roles need the Roles & access edit permission.
  const forStudents = editing ? editing.kind === 'STUDENT' : group === 'students';
  // The student licence: once it's used up, no student can be added — said before the form is filled, not after.
  const licence = useQuery({ queryKey: ['people', 'licence'], queryFn: () => api.get<{ limit: number | null; used: number; left: number | null }>(viaPath('/people/licence', via)), enabled: open && !editing && forStudents });
  const noSeats = !editing && forStudents && licence.data?.left === 0;
  const roleList = (rolesQ.data?.items ?? []).filter((r) => !r.waiting && isStudentRole(r) === forStudents && (limited || can('core.roles.edit') || !!r.personKind));
  const ay = s?.now.ayStart ?? new Date().getFullYear();
  const baseKind: Kind = forStudents ? 'STUDENT' : 'FACULTY';
  const [f, setF] = useState<Form>(() => EMPTY(baseKind));
  // What the form held when it opened — closing after a change asks first.
  const [initial, setInitial] = useState<Form | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Adding someone goes in two steps, as tabs: 1 = role, details, department · 2 = permissions.
  const [step, setStep] = useState<1 | 2>(1);
  const set = (p: Partial<Form>) => {
    setF((x) => ({ ...x, ...p }));
    setErrors((e) => {
      const n = { ...e };
      for (const k of Object.keys(p)) delete n[k];
      return n;
    });
  };

  // Load the person being edited, or an empty form.
  useEffect(() => {
    if (!open) return;
    setErrors({});
    setConfirmClose(false);
    setStep(1);
    if (editing) {
      const loaded: Form = {
        ...EMPTY(baseKind),
        kind: (editing.kind ?? 'STUDENT') as Kind,
        rollNumber: editing.rollNumber ?? '',
        employeeId: editing.employeeId ?? '',
        name: editing.name,
        initial: editing.initial ?? '',
        gender: editing.gender ?? '',
        designation: editing.designation ?? '',
        employment: editing.employment ?? '',
        hallThings: editing.hallThings ?? [],
        email: editing.email,
        mobile: editing.mobile?.replace('+91 ', '') ?? '',
        degreeId: editing.academic.degree?.id ?? '',
        departmentId: editing.academic.department?.id ?? '',
        sectionId: editing.academic.section?.id ?? '',
        admissionYear: String(editing.admissionYear ?? ay),
        permissions: editing.permissionOverrides ?? { grant: [], revoke: [] },
        batchYear: String(Number(editing.academic.batch?.label.slice(0, 4)) || editing.admissionYear || ay),
        kindPicked: true,
        places: (editing.places ?? []).map((p) => ({ degreeId: p.degreeId, departmentId: p.departmentId, batchId: p.batchId, sectionId: p.sectionId, access: p.access })),
      };
      setF(loaded);
      setInitial(loaded);
      return;
    }
    const blank = { ...EMPTY(baseKind), ...(defaults ?? {}) };
    setF(blank);
    setInitial(blank);
    try {
      localStorage.removeItem(`${DRAFT_KEY}.students`);
      localStorage.removeItem(`${DRAFT_KEY}.staff`);
    } catch {
      /* storage unavailable */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing?.id, group]);

  // Editing: the roles they hold beyond the default for their kind (else the default) — shown by category, changeable.
  // From a module's People page only that module's roles are listed (their others stay as they are).
  const heldRoleIds = useMemo(() => {
    if (!editing || !rolesQ.data) return [] as string[];
    const known = (id: string) => rolesQ.data!.items.find((r) => r.id === id);
    const beyond = editing.roles.filter((r) => known(r.id) && known(r.id)!.personKind !== editing.kind).map((r) => r.id);
    return beyond.length ? beyond : editing.roles.filter((r) => known(r.id)).map((r) => r.id).slice(0, 1);
  }, [editing, rolesQ.data]);
  useEffect(() => {
    if (!editing || !heldRoleIds.length || !roleCats.data) return;
    const rows = rowsOf(heldRoleIds);
    const empty = (x: Form) => !x.rows.some((r) => r.roleIds.length);
    setF((x) => (empty(x) ? { ...x, rows } : x));
    setInitial((x) => (x && empty(x) ? { ...x, rows } : x));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, heldRoleIds, roleCats.data]);

  // Closing: straight away when nothing changed; otherwise ask first. Reopening always starts empty.
  // (Esc keeps the handler from when the dialog opened, so it reads the latest state through refs.)
  const dirty = !!initial && JSON.stringify(f) !== JSON.stringify(initial);
  const finish = () => {
    setConfirmClose(false);
    setF(EMPTY(baseKind));
    setInitial(null);
    setErrors({});
    onClose();
  };
  const latest = useRef({ dirty, busy: false, finish });

  const isStudent = f.kind === 'STUDENT';
  // Their roles, across the category rows (the first is their main one).
  const roleIds = [...new Set(f.rows.flatMap((r) => r.roleIds))];
  const selectedRoles = roleIds.map((id) => roleList.find((r) => r.id === id)).filter((r): r is RoleOption => !!r);
  const selectedRole = selectedRoles[0];
  // The person gets the chosen roles plus the default (core) role for their kind — unless a chosen role is itself
  // made for their kind (Hall support staff: nothing but their hall duties). Editing shows the roles they hold.
  const baseRoleId = roleList.find((r) => r.personKind === f.kind && !r.moduleKey)?.id;
  const ownKind = selectedRoles.some((r) => r.personKind === f.kind);
  const roleChanged = !!editing && roleIds.length > 0 && (roleIds.length !== heldRoleIds.length || roleIds.some((id) => !heldRoleIds.includes(id)));
  const permissionRoleIds =
    editing && !roleChanged ? editing.roles.map((r) => r.id) : [...new Set([...roleIds, ownKind ? '' : baseRoleId].filter((x): x is string => !!x))];
  // The role list is shown (staff always; students when there's more than one student role) — then it must be picked.
  // Editing shows it too, to change the role, for whoever may give roles.
  const showRole = detailsOnly ? false : editing ? roleList.length > 0 && (can('core.roles.edit') || limited) && (!forStudents || roleList.length > 1) : forStudents ? roleList.length > 1 : true;
  // Adding someone: their permissions come from the role, so they show once a role is picked.
  const awaitingRole = !editing && showRole && (roleList.length > 0 ? !roleIds.length : !f.kindPicked);
  // Two tabs (Details, then Permissions) only when a role is picked here; People's own form is details only.
  const wizard = !detailsOnly;
  // The permissions table needs Roles & access → View; without it, step 2 says what the role gives.
  const seesPermissions = permissionRoleIds.length > 0 && can('core.roles.view');
  // Students need a degree (chosen by the user); for staff and faculty it's optional.
  const degree = s?.degrees.find((d) => d.id === f.degreeId);
  // Degree, department, batch and section: what Academic structure has — they're set up there first. Non-teaching staff's
  // departments aren't part of it, so theirs also list Dynamic fields' Other departments (names with no degree).
  type Names = { items: string[]; categories?: Record<string, string[]> };
  const deptNames = useQuery({ queryKey: ['fields', 'options', 'department_name'], queryFn: () => api.get<Names>('/fields/options', { kind: 'department_name' }), enabled: open, staleTime: 30_000 });
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const depts = s?.departments.filter((d) => !degree || d.degreeId === degree.id) ?? [];
  const dept = depts.find((d) => d.id === f.departmentId);
  const batchYear = Number(f.batchYear) || 0;
  const year = Number(f.admissionYear) || 0;
  const duration = degree?.durationYears ?? 4;
  const batchRow = s?.batches.find((b) => b.degreeId === degree?.id && b.admissionYear === batchYear);
  // The department's batches, newest first: running or to come (and the student's own, when editing).
  const runsBatch = (departmentId: string, batchId?: string) => !!s?.departmentBatches.some((l) => l.departmentId === departmentId && l.batchId === batchId);
  const batches = s && dept ? s.batches.filter((b) => b.id === batchRow?.id || (b.degreeId === dept.degreeId && b.status !== 'GRADUATED' && runsBatch(dept.id, b.id))).sort((a, b) => b.admissionYear - a.admissionYear) : [];
  // The sections the batch uses now (and the student's own, when editing — it may be an earlier semester's).
  const sections = s && dept && batchRow ? s.sections.filter((x) => x.departmentId === dept.id && x.batchId === batchRow.id && (isCurrentSection(s, x) || x.id === f.sectionId)) : [];

  // Roll number / employee ID must be unique in the college.
  const codeField = isStudent ? 'rollNumber' : 'employeeId';
  const code = isStudent ? f.rollNumber : f.employeeId;
  const [debCode, setDebCode] = useState(code);
  useEffect(() => {
    const id = setTimeout(() => setDebCode(code), 300);
    return () => clearTimeout(id);
  }, [code]);
  const codeCheck = useQuery({
    queryKey: ['people', 'check', codeField, debCode, editing?.id],
    queryFn: () => api.get<{ available: boolean; takenBy?: string | null }>('/people/check', { [codeField]: debCode, exclude: editing?.id, via: via ?? undefined }),
    enabled: open && debCode.trim().length >= 3,
  });
  const codeTaken = codeCheck.data && !codeCheck.data.available ? `Already used by ${codeCheck.data.takenBy ?? 'someone'}` : null;

  const domain = me?.college?.emailDomain;
  const emailHint = isStudent && domain && f.email.includes('@') && !f.email.toLowerCase().endsWith(`@${domain}`) ? `Use a ${domain} address for students` : null;

  const validate = () => {
    const e: Record<string, string> = {};
    if (showRole && (roleList.length ? !roleIds.length : !f.kindPicked)) e.roleId = 'Select a role';
    if (f.name.trim().length < 2) e.name = 'Enter the name';
    if (!f.initial.trim()) e.initial = 'Enter the initial';
    if (isStudent && !/^[A-Za-z0-9-]{3,20}$/.test(f.rollNumber)) e.rollNumber = 'Enter the roll number';
    if (!isStudent && !/^[A-Za-z0-9-]{2,20}$/.test(f.employeeId)) e.employeeId = 'Enter the employee ID';
    if (!isStudent && !f.designation.trim()) e.designation = 'Enter the designation';
    if (!isStudent && detailsOnly && !f.kindPicked) e.kind = 'Choose teaching or non-teaching';
    if (!isStudent && !f.employment) e.employment = 'Choose full time or part time';
    if (codeTaken) e[codeField] = codeTaken;
    if (!f.gender) e.gender = 'Choose a gender';
    if (isStudent && !f.batchYear) e.batchYear = `Choose the ${t('label.batch', { lower: true })}`;
    else if (isStudent && (year < batchYear || year > batchYear + duration - 1)) e.admissionYear = `Between ${batchYear} and ${batchYear + duration - 1} for this ${t('label.batch', { lower: true })}`;
    if (!/^\S+@\S+\.\S+$/.test(f.email)) e.email = 'Enter a valid email';
    const digits = f.mobile.replace(/\D/g, '');
    if (!digits) e.mobile = 'Enter the mobile number';
    else if (!/^[6-9]\d{9}$/.test(digits.slice(-10))) e.mobile = 'Enter a 10-digit mobile number';
    if (isStudent && !degree) e.degreeId = `Choose a ${t('label.degree', { lower: true })}`;
    if (isStudent && !f.departmentId) e.departmentId = `Choose a ${t('label.department', { lower: true })}`;
    return e;
  };

  const payload = () => ({
    kind: f.kind,
    name: f.name,
    initial: f.initial,
    gender: f.gender || undefined,
    rollNumber: isStudent ? f.rollNumber : '',
    employeeId: !isStudent ? f.employeeId : '',
    designation: f.designation,
    employment: isStudent ? null : f.employment || null,
    hallThings: isStudent ? [] : f.hallThings,
    email: f.email,
    mobile: f.mobile,
    degreeId: degree?.id ?? null,
    departmentId: f.departmentId || null,
    sectionId: isStudent ? f.sectionId || null : null,
    admissionYear: isStudent ? year : null,
    batchYear: isStudent ? batchYear : null,
    modules: f.modules,
    sendInvite: f.sendInvite,
    roleIds: !detailsOnly && roleIds.length ? roleIds : undefined,
    permissions: !detailsOnly && can('core.roles.edit') ? f.permissions : undefined,
    places: !detailsOnly && can('core.roles.edit') && f.kind !== 'STUDENT' ? f.places : undefined,
  });

  const save = useMutation({
    mutationFn: () =>
      editing
        ? api.patch<PersonDetail>(viaPath(`/people/${editing.id}`, via), {
            ...payload(),
            // Staff can move between teaching and non-teaching; students stay students.
            kind: detailsOnly && editing.kind !== 'STUDENT' ? f.kind : undefined,
            // Modules switched on / off in the form (only the ones changed).
            modules: Object.keys(f.modules).length ? f.modules : undefined,
            sendInvite: undefined,
            ...(editing.kind === 'STUDENT' ? {} : { rollNumber: undefined, admissionYear: undefined, sectionId: undefined }),
            // Only changed roles are sent (they replace the old ones, and their modules follow).
            roleIds: roleChanged ? roleIds : undefined,
          })
        : api.post<PersonDetail>(viaPath('/people', via), payload()),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ['people'] });
      void qc.invalidateQueries({ queryKey: ['setup'] });
      void qc.invalidateQueries({ queryKey: ['structure'] });
      qc.setQueryData(['people', 'one', p.id], p);
      toast({ message: editing ? `${p.name} updated` : f.sendInvite ? `${p.name} added · invite sent to ${p.email}` : `${p.name} added` });
      finish();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) {
        setErrors(e.fieldErrors);
        if (Object.keys(e.fieldErrors).some((k) => k !== 'permissions')) setStep(1);
      } else toast({ message: e.message, tone: 'error' });
    },
  });

  latest.current = { dirty, busy: save.isPending, finish };
  const requestClose = () => {
    if (latest.current.busy) return;
    if (latest.current.dirty) setConfirmClose(true);
    else latest.current.finish();
  };

  const submit = () => {
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return setStep(1);
    save.mutate();
  };
  // Step 1 is checked before the Permissions tab opens; what's missing stays on step 1, marked.
  const next = () => {
    const e = validate();
    setErrors(e);
    setStep(Object.keys(e).length ? 1 : 2);
  };

  const kindLabel: Record<Kind, string> = { STUDENT: t('label.student'), FACULTY: t('label.staff') === 'Staff' ? 'Faculty' : t('label.staff'), STAFF: 'Non-teaching staff' };
  // Non-teaching staff for roles made for them, or named like it (Security Guard, Electrician, Office Staff …); faculty
  // otherwise. The Type switch beside the roles changes it.
  const STAFF_NAMES = /staff|guard|security|electric|technician|housekeep|maintenance|cleaner|clerk|office|support|assistant|driver|attender|helper|\beb\b/i;
  const kindOf = (r: RoleOption): Kind => (forStudents ? 'STUDENT' : r.personKind === 'STAFF' || (r.personKind !== 'FACULTY' && STAFF_NAMES.test(r.name)) ? 'STAFF' : 'FACULTY');
  const setKind = (k: Kind) => set({ kind: k, kindPicked: true, ...(k !== f.kind ? { degreeId: '', departmentId: '', sectionId: '' } : {}) });
  // Non-teaching staff: a department only (any of the college's) — no degree to pick.
  const deptOnly = detailsOnly && f.kind === 'STAFF';
  const staffDepts = s?.staffDepartments ?? [];
  const byName = (n: string) => n.toLowerCase();
  const degreeOptions = (s?.degrees ?? []).map((d) => ({ value: d.id, label: d.name, hint: d.shortName })).sort((a, b) => byName(a.label).localeCompare(byName(b.label)));
  // The college's departments that can be picked: the degree's; with no degree, every one (a degree's or on its own).
  const knownDepts: Array<{ id: string; name: string; degreeId?: string }> = degree ? depts : deptOnly ? staffDepts : [...(s?.departments ?? []), ...(isStudent ? [] : staffDepts)];
  // Non-teaching staff: an Other department in Dynamic fields is made when they're saved ("new:<name>").
  const otherDepts = deptOnly ? (deptNames.data?.items ?? []).filter((n) => !deptNames.data?.categories?.[n]?.length && !knownDepts.some((d) => same(d.name, n))) : [];
  const deptOptions = [
    ...knownDepts
      .filter((d, i) => knownDepts.findIndex((x) => same(x.name, d.name)) === i)
      .map((d) => ({ value: d.id, label: d.name, hint: d.degreeId ? s?.degrees.find((g) => g.id === d.degreeId)?.shortName : undefined })),
    ...otherDepts.map((n) => ({ value: `new:${n}`, label: n })),
  ].sort((a, b) => byName(a.label).localeCompare(byName(b.label)));
  const noPlaces = !!s && !s.degrees.length && (isStudent || (!staffDepts.length && !otherDepts.length));
  // A row's roles changed. Adding: the first role picked sets the type (Faculty / Non-teaching), and permissions start
  // again from the roles.
  const pickRoles = (i: number, ids: string[]) => {
    const rows = f.rows.map((r, j) => (j === i ? { ...r, roleIds: ids } : r));
    if (editing) return set({ rows });
    const first = !roleIds.length && ids.length ? roleList.find((r) => r.id === ids[0]) : undefined;
    const k = first ? kindOf(first) : f.kind;
    set({ rows, permissions: { grant: [], revoke: [] }, ...(first ? { kind: k, kindPicked: true } : {}), ...(k !== f.kind ? { departmentId: '', sectionId: '' } : {}) });
  };
  // Roles listed under each of their categories (a role in Institution and Academic shows under both), in the order of
  // Dynamic fields → Role categories; roles without a category stay under their group.
  const catNames = new Map((roleCats.data?.items ?? []).map((c) => [c.key, c.name]));
  const headingsOf = (r: RoleOption) => {
    const cats = (r.categories ?? []).filter((c) => catNames.has(c)).map((c) => catNames.get(c)!);
    return cats.length ? cats : [r.group];
  };
  // From a module's People page (Hall booking → People …): only that module's category, already picked.
  const viaGroup = via ? (catNames.get(via) ?? null) : null;
  const groups = viaGroup ? [viaGroup] : [...new Set([...(roleCats.data?.items ?? []).map((c) => c.name), ...roleList.flatMap(headingsOf)])].filter((g) => roleList.some((r) => headingsOf(r).includes(g)));
  /** A row's category — on a module's People page always the module's. */
  const catOf = (row: { category: string }) => viaGroup ?? row.category;
  // Roles grouped into category rows (each role under its first category) — for someone being edited.
  function rowsOf(ids: string[]) {
    const out: Form['rows'] = [];
    for (const id of ids) {
      const r = roleList.find((x) => x.id === id);
      const g = viaGroup ?? (r ? headingsOf(r)[0] ?? '' : '');
      const row = out.find((x) => x.category === g);
      if (row) row.roleIds.push(id);
      else out.push({ category: g, roleIds: [id] });
    }
    return out.length ? out : [{ category: '', roleIds: [] }];
  }
  // A row's category: its roles that aren't in the new one let go.
  const pickCategory = (i: number, g: string) => {
    const keep = (f.rows[i]?.roleIds ?? []).filter((id) => {
      const r = roleList.find((x) => x.id === id);
      return r && headingsOf(r).includes(g);
    });
    set({ rows: f.rows.map((r, j) => (j === i ? { category: g, roleIds: keep } : r)) });
  };
  const usedCategories = new Set(f.rows.map(catOf).filter(Boolean));
  const addRow = () => set({ rows: [...f.rows, { category: groups.find((g) => !usedCategories.has(g)) ?? '', roleIds: [] }] });
  const removeRow = (i: number) => set({ rows: f.rows.length > 1 ? f.rows.filter((_, j) => j !== i) : [{ category: '', roleIds: [] }] });
  const pill = (on: boolean) =>
    cx(
      'h-[30px] rounded-7 border px-3 text-13 transition-all',
      on ? 'border-card bg-white font-medium text-ink shadow-[0_1px_2px_rgba(23,24,27,.08)]' : 'border-transparent text-ink-3 hover:bg-white/60 hover:text-ink',
    );

  return (
    <>
      <Dialog
        open={open}
        onClose={requestClose}
        confirmDiscard={false}
        width={1040}
        title={editing ? `Edit ${editing.name}` : forStudents ? `Add ${t('label.student', { lower: true })}` : 'Add staff'}
        stamp={editing ? <CreatedStamp entity={{ type: 'user', id: editing.id }} /> : <CreatedStamp live />}
        footer={
          // Adding in two steps: step 1 goes on with Next (checking it first); only step 2 adds them.
          wizard && step === 1 ? (
            <>
              <Button onClick={requestClose}>Cancel</Button>
              <Button variant="primary" onClick={next} disabled={noSeats}>
                Next
                <Icon name="chevRight" size={14} />
              </Button>
            </>
          ) : (
            <>
              {/* Step 2: back to step 1 (what's filled in stays). */}
              {wizard && (
                <Button onClick={() => setStep(1)} className="mr-auto">
                  <Icon name="chevLeft" size={14} />
                  Back
                </Button>
              )}
              {!editing && (
                <label className="mr-2 flex items-center gap-2.5 text-13 text-ink-2">
                  <Toggle checked={f.sendInvite} onChange={(v) => set({ sendInvite: v })} label="Send sign-in invite" />
                  Send sign-in invite by email
                </label>
              )}
              <Button onClick={requestClose}>Cancel</Button>
              <Button variant="primary" loading={save.isPending} onClick={submit} disabled={noSeats}>
                {editing ? 'Save changes' : forStudents ? `Add ${t('label.student', { lower: true })}` : 'Add staff'}
              </Button>
            </>
          )
        }
      >
        <form
          className="flex flex-col gap-3"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (wizard && step === 1) next();
            else submit();
          }}
        >
          {noSeats && (
            <div role="alert" className="flex items-start gap-2.5 rounded-10 border border-danger/30 bg-danger-wash px-4 py-3 text-13 text-danger">
              <Icon name="warn" size={15} className="mt-0.5 shrink-0" />
              <span>
                All {licence.data!.limit!.toLocaleString('en-IN')} student licences are used ({licence.data!.used.toLocaleString('en-IN')} students). Buy more licences from Kalvi to add more students.
              </span>
            </div>
          )}
          {wizard && <StepTabs step={step} onStep={(n) => (n === 1 ? setStep(1) : next())} />}
          {/* Step 1: role, details, department (one tab when adding; just the fields when editing) */}
          <div hidden={wizard && step !== 1} className="flex flex-col gap-3">
          {/* Role */}
          {showRole && (
            <div className="grid grid-cols-4 gap-3 max-[760px]:grid-cols-2">
              {roleList.length > 0 && (
                // One row per category: the category, then one or more of its roles. "+ Add another category" for more.
                <div className="col-span-4 flex flex-col gap-2.5 max-[760px]:col-span-2">
                  {f.rows.map((row, i) => {
                    const category = catOf(row);
                    const inRow = roleList.filter((r) => headingsOf(r).includes(category));
                    return (
                      <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_32px] items-start gap-3 max-[760px]:grid-cols-1">
                        <Field label={i === 0 ? 'Category' : 'Another category'} required={i === 0} help={category ? `${inRow.length} roles` : undefined}>
                          {(id) => (
                            <SearchSelect
                              id={id}
                              label={`Category ${i + 1}`}
                              placeholder="Select category"
                              value={category}
                              disabled={!!viaGroup}
                              onChange={(g) => pickCategory(i, g)}
                              options={groups
                                .filter((g) => g === category || !usedCategories.has(g))
                                .map((g) => ({ value: g, label: g, hint: roleList.filter((r) => headingsOf(r).includes(g)).map((r) => r.name).slice(0, 4).join(', ') }))}
                            />
                          )}
                        </Field>
                        <Field
                          label={i === 0 ? 'Roles' : 'Its roles'}
                          required={i === 0}
                          error={i === 0 ? errors.roleId : undefined}
                          help={row.roleIds.length ? row.roleIds.map((id) => roleList.find((r) => r.id === id)?.name).filter(Boolean).join(' · ') : category ? 'Pick one or more' : 'Pick a category first'}
                        >
                          {(id) => (
                            <MultiSelect
                              id={id}
                              size="lg"
                              label={`Roles in ${category || 'this category'}`}
                              allLabel={category ? 'Select roles' : 'Pick a category first'}
                              searchable
                              invalid={i === 0 && !!errors.roleId}
                              options={inRow.map((r) => ({ value: r.id, label: r.name, count: r.users || undefined }))}
                              value={row.roleIds}
                              onChange={(ids) => pickRoles(i, ids)}
                              empty="No roles in this category"
                            />
                          )}
                        </Field>
                        <span className="pt-[26px] max-[760px]:hidden">
                          {f.rows.length > 1 && (
                            <button type="button" aria-label={`Remove ${category || 'this category'}`} onClick={() => removeRow(i)} className="inline-flex h-9 w-8 items-center justify-center rounded-7 text-ink-4 hover:bg-danger-wash hover:text-danger">
                              <Icon name="x" size={14} />
                            </button>
                          )}
                        </span>
                      </div>
                    );
                  })}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    {!viaGroup && groups.some((g) => !usedCategories.has(g)) && f.rows.every((r) => r.category) && (
                      <button type="button" onClick={addRow} className="inline-flex items-center gap-1 text-13 font-medium text-link hover:underline">
                        <Icon name="plus" size={13} />
                        Add another category
                      </button>
                    )}
                    {/* Staff: Faculty or Non-teaching — set from the first role, changeable. */}
                    {!forStudents && roleIds.length > 0 && !editing && (
                      <span className="ml-auto flex items-center gap-2 text-12 text-ink-3">
                        Type
                        <Segmented
                          label="Type"
                          value={f.kind === 'STAFF' ? 'STAFF' : 'FACULTY'}
                          onChange={(v) => setKind(v as Kind)}
                          options={[
                            { value: 'FACULTY', label: kindLabel.FACULTY },
                            { value: 'STAFF', label: kindLabel.STAFF },
                          ]}
                        />
                      </span>
                    )}
                  </div>
                </div>
              )}
              {roleList.length === 0 && (
                <Field label="Role" required error={errors.roleId} className="col-span-2">
                  {(id) => (
                    <Select
                      id={id}
                      value={f.kindPicked ? f.kind : ''}
                      invalid={!!errors.roleId}
                      onChange={(e) => set({ kind: e.target.value as Kind, kindPicked: true, rows: [{ category: '', roleIds: [] }], departmentId: '', sectionId: '' })}
                    >
                      <option value="" disabled>
                        Select role
                      </option>
                      {(forStudents ? (['STUDENT'] as const) : (['FACULTY', 'STAFF'] as const)).map((k) => (
                        <option key={k} value={k}>
                          {kindLabel[k]}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
            </div>
          )}

          {/* Details */}
          <Group title="Details">
            <div className="grid grid-cols-4 gap-3 max-[760px]:grid-cols-2">
              <Field label="Full name" required error={errors.name} className="col-span-2">
                {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} value={f.name} onChange={(e) => set({ name: e.target.value })} data-autofocus />}
              </Field>
              <Field label="Initial" required error={errors.initial}>
                {(id, d, inv) => <Input id={id} aria-describedby={d} invalid={inv} value={f.initial} onChange={(e) => set({ initial: e.target.value })} />}
              </Field>
              <Field label={isStudent ? 'Roll number' : 'Employee ID'} required error={errors[codeField] ?? codeTaken}>
                {(id, d, inv) => (
                  <Input
                    id={id}
                    aria-describedby={d}
                    invalid={inv}
                    valid={codeCheck.data?.available && code.length >= 3}
                    mono
                    value={code}
                    onChange={(e) => set({ [codeField]: e.target.value.toUpperCase() } as Partial<Form>)}
                  />
                )}
              </Field>
              <Field label="Email" required error={errors.email ?? emailHint} className="col-span-2">
                {(id, d, inv) => (
                  <Input
                    id={id}
                    aria-describedby={d}
                    invalid={inv}
                    type="email"
                    value={f.email}
                    onChange={(e) => set({ email: e.target.value })}
                    placeholder={domain ? `name@${domain}` : 'name@college.edu'}
                  />
                )}
              </Field>
              <Field label="Mobile" required error={errors.mobile}>
                {(id, d, inv) => (
                  <PrefixedInput
                    prefix="+91"
                    id={id}
                    aria-describedby={d}
                    invalid={inv}
                    aria-label="Mobile number"
                    inputMode="tel"
                    value={f.mobile}
                    onChange={(e) => set({ mobile: e.target.value })}
                    className="max-w-none"
                  />
                )}
              </Field>
              <div className="flex flex-col gap-1.5">
                <Label required>Gender</Label>
                <div className="flex gap-[3px] self-start rounded-9 bg-shell p-[3px]" role="radiogroup" aria-label="Gender">
                  {(
                    [
                      ['FEMALE', 'Female'],
                      ['MALE', 'Male'],
                      ['OTHER', 'Other'],
                    ] as const
                  ).map(([g, label]) => (
                    <button
                      key={g}
                      type="button"
                      role="radio"
                      aria-checked={f.gender === g}
                      onClick={() => set({ gender: f.gender === g ? '' : g })}
                      className={cx(pill(f.gender === g), 'h-7 px-2.5')}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {errors.gender && <span className="text-12 text-danger">{errors.gender}</span>}
              </div>
              {!isStudent && detailsOnly && (
                <div className="flex flex-col gap-1.5">
                  <Label required>Type</Label>
                  <div className="flex gap-[3px] self-start rounded-9 bg-shell p-[3px]" role="radiogroup" aria-label="Type">
                    {(
                      [
                        ['FACULTY', 'Teaching'],
                        ['STAFF', 'Non-teaching'],
                      ] as const
                    ).map(([k, label]) => (
                      <button key={k} type="button" role="radio" aria-checked={f.kindPicked && f.kind === k} onClick={() => setKind(k)} className={cx(pill(f.kindPicked && f.kind === k), 'h-7 px-2.5')}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {errors.kind && <span className="text-12 text-danger">{errors.kind}</span>}
                </div>
              )}
              {!isStudent && (
                <div className="flex flex-col gap-1.5">
                  <Label required>Employment</Label>
                  <div className="flex gap-[3px] self-start rounded-9 bg-shell p-[3px]" role="radiogroup" aria-label="Employment">
                    {(
                      [
                        ['FULL_TIME', 'Full time'],
                        ['PART_TIME', 'Part time'],
                      ] as const
                    ).map(([v, label]) => (
                      <button key={v} type="button" role="radio" aria-checked={f.employment === v} onClick={() => set({ employment: v })} className={cx(pill(f.employment === v), 'h-7 px-2.5')}>
                        {label}
                      </button>
                    ))}
                  </div>
                  {errors.employment && <span className="text-12 text-danger">{errors.employment}</span>}
                </div>
              )}
              {!isStudent && (
                <Field label="Designation" required error={errors.designation} className="col-span-2">
                  {(id, d, inv) => (
                    <Input
                      id={id}
                      aria-describedby={d}
                      invalid={inv}
                      value={f.designation}
                      onChange={(e) => set({ designation: e.target.value })}
                      placeholder={f.kind === 'FACULTY' ? 'Assistant Professor' : 'Office Superintendent'}
                    />
                  )}
                </Field>
              )}
            </div>
          </Group>

          {/* Academic */}
          <Group title={isStudent ? 'Academic' : t('label.department')}>
            {noPlaces ? (
              <p className="text-13 text-ink-3">Add degrees, departments, batches and sections in Academic Structure first.</p>
            ) : (
              <div className="grid grid-cols-4 gap-3 max-[760px]:grid-cols-2">
                {/* Degree and department: Academic structure's, searchable. Staff may leave them unset. */}
                {!deptOnly && (
                <Field label={t('label.degree')} required={isStudent} optional={!isStudent} error={errors.degreeId}>
                  {(id) => (
                    <SearchSelect
                      id={id}
                      label={t('label.degree')}
                      placeholder={isStudent ? 'Choose' : 'Not set'}
                      value={degree?.id ?? ''}
                      invalid={!!errors.degreeId}
                      onChange={(v) => set({ degreeId: v, departmentId: '', batchYear: '', admissionYear: '', sectionId: '' })}
                      options={[...(isStudent ? [] : [{ value: '', label: 'Not set' }]), ...degreeOptions]}
                    />
                  )}
                </Field>
                )}
                <Field label={t('label.department')} required={isStudent} optional={!isStudent} error={errors.departmentId} className={isStudent ? undefined : deptOnly ? 'col-span-2' : 'col-span-3'}>
                  {(id) => (
                    <SearchSelect
                      id={id}
                      label={t('label.department')}
                      placeholder={isStudent ? (degree ? 'Choose' : `${t('label.degree')} first`) : 'Not set'}
                      value={f.departmentId}
                      invalid={!!errors.departmentId}
                      disabled={isStudent && !degree}
                      // A department of the college picked first fills in its degree; the batch stays if it runs that too.
                      onChange={(v) => set({ departmentId: v, sectionId: '', ...(runsBatch(v, batchRow?.id) ? {} : { batchYear: '', admissionYear: '' }), ...(v && !v.startsWith('new:') && !degree ? { degreeId: s?.departments.find((d) => d.id === v)?.degreeId ?? '' } : {}) })}
                      options={[...(isStudent ? [] : [{ value: '', label: 'Not set' }]), ...deptOptions]}
                    />
                  )}
                </Field>
                {isStudent && (
                  <Field
                    label={t('label.batch')}
                    required
                    error={errors.batchYear || errors.admissionYear}
                    help={dept && !batches.length ? 'None yet — add it in Academic Structure' : !batchRow ? undefined : batchRow.status === 'UPCOMING' ? `Starts June ${batchRow.admissionYear}` : `${t('label.semester')} ${batchRow.semester} now`}
                  >
                    {(id) => (
                      <Select id={id} value={f.batchYear} invalid={!!(errors.batchYear || errors.admissionYear)} disabled={!batches.length} onChange={(e) => set({ batchYear: e.target.value, admissionYear: e.target.value, sectionId: '' })}>
                        <option value="" disabled>
                          {dept ? 'Choose' : `${t('label.department')} first`}
                        </option>
                        {batches.map((b) => (
                          <option key={b.id} value={b.admissionYear}>
                            {b.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}
                {isStudent && (
                  <Field label={t('label.section')} help={!batchRow ? `${t('label.batch')} first` : sections.length ? 'Optional' : 'None yet — add it in Academic Structure'} error={errors.sectionId}>
                    {(id) => (
                      <Select id={id} value={f.sectionId} onChange={(e) => set({ sectionId: e.target.value })} disabled={!sections.length}>
                        <option value="">None</option>
                        {sections.map((x) => (
                          <option key={x.id} value={x.id}>
                            {t('label.section')} {x.name}
                            {s && !isCurrentSection(s, x) ? ` · ${t('label.semester')} ${x.semester}` : ''}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                )}
              </div>
            )}
          </Group>
          </div>
          {wizard ? (
            <div hidden={step !== 2} className="flex flex-col gap-3">
              <span className="text-12 text-ink-3">
                {awaitingRole ? 'Pick a role in step 1 first' : seesPermissions ? 'What they can do — from their role; tick to add or take away' : 'What they can do comes from their role'}
              </span>
              {!awaitingRole && !seesPermissions && (
                <div className="flex items-start gap-2.5 rounded-10 border border-hairline bg-subtle px-3.5 py-3 text-13 text-ink-2">
                  <Icon name="info" size={15} className="mt-0.5 shrink-0 text-ink-3" />
                  <span>
                    They get everything the <b className="font-semibold text-ink">{(selectedRoles.length ? selectedRoles.map((r) => r.name).join(', ') : editing?.roles.map((r) => r.name).join(', ')) || (isStudent ? t('label.student') : 'staff')}</b> {selectedRoles.length > 1 ? 'roles give' : 'role gives'}. Changing single permissions for one person needs Roles &amp; access — ask an admin{editing ? '' : ' after adding them'}.
                  </span>
                </div>
              )}
              {!awaitingRole && seesPermissions && (
                <PermissionPicker
                  alwaysOpen
                  roleIds={permissionRoleIds}
                  // Only the modules their role gives (Roles & access) — adding or editing; a changed role brings its own.
                  modulesOf={roleIds.length ? roleIds : undefined}
                  moduleOn={(k) => f.modules[k] ?? !(editing?.modulesOff ?? []).includes(k)}
                  onModule={(k, on) => set({ modules: { ...f.modules, [k]: on } })}
                  value={f.permissions}
                  onChange={(v) => set({ permissions: v })}
                  editable={can('core.roles.edit')}
                  places={isStudent ? undefined : f.places}
                  onPlaces={isStudent ? undefined : (v) => set({ places: v })}
                  hallThings={!isStudent && hallEnabled ? f.hallThings : undefined}
                  onHallThings={!isStudent && hallEnabled ? (v) => set({ hallThings: v }) : undefined}
                />
              )}
            </div>
          ) : null}
          <button type="submit" className="hidden" aria-hidden="true" tabIndex={-1} />
        </form>
      </Dialog>
      <Dialog
        open={open && confirmClose}
        onClose={() => setConfirmClose(false)}
        width={420}
        title={editing ? 'Discard your changes?' : forStudents ? `Discard this ${t('label.student', { lower: true })}?` : 'Discard this staff member?'}
        description={editing ? `Your changes to ${editing.name} won’t be saved.` : 'What you entered is cleared — the form opens empty next time.'}
        footer={
          <>
            <Button onClick={() => setConfirmClose(false)} data-autofocus>
              Keep editing
            </Button>
            <Button variant="danger" onClick={finish}>
              Discard
            </Button>
          </>
        }
      />
    </>
  );
}

/**
 * The two steps of adding someone, as tabs over the form: Step 1 · Details, Step 2 · Permissions. Opening Permissions
 * checks step 1 first (what's missing keeps you there, marked); once past it, step 1's number turns to a tick.
 */
function StepTabs({ step, onStep }: { step: 1 | 2; onStep: (n: 1 | 2) => void }) {
  const items: Array<[1 | 2, string, string]> = [
    [1, 'Details', 'Role, details and department'],
    [2, 'Permissions', 'What they can do'],
  ];
  return (
    <div role="tablist" aria-label="Steps" className="flex items-stretch border-b border-line">
      {items.map(([n, title, sub], i) => {
        const on = step === n;
        const done = n === 1 && step === 2;
        return (
          <Fragment key={n}>
            {/* The line joining the steps — green once step 1 is done. */}
            {i > 0 && <span aria-hidden="true" className={cx('mb-1 h-px w-24 shrink-0 self-center transition-colors max-[560px]:w-6', step === 2 ? 'bg-accent' : 'bg-line')} />}
            <button
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => onStep(n)}
              className={cx('relative -mb-px flex min-w-0 items-center gap-3 border-b-2 px-4 pb-3 pt-2 text-left transition-colors', on ? 'border-accent' : 'border-transparent hover:bg-shell/60')}
            >
              <span
                className={cx(
                  'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-13 font-semibold transition-colors',
                  on || done ? 'bg-accent text-white shadow-[0_2px_6px_-2px_rgba(29,93,82,.55)]' : 'bg-shell text-ink-3 ring-1 ring-line',
                )}
              >
                {done ? <Icon name="check" size={13} strokeWidth={3} /> : n}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5 leading-tight">
                <span className={cx('text-[13.5px] font-semibold', on ? 'text-accent' : done ? 'text-ink' : 'text-ink-3')}>
                  Step {n} · {title}
                </span>
                <span className="truncate text-12 text-ink-4">{sub}</span>
              </span>
            </button>
          </Fragment>
        );
      })}
    </div>
  );
}

/** A section of the form: a heading over its fields, set off by a thin line (no cards — the steps are the tabs). */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2.5 border-t border-line-soft pt-3">
      <legend className="sr-only">{title}</legend>
      <span className="text-13 font-semibold text-ink">{title}</span>
      {children}
    </fieldset>
  );
}

function Label({ children, required }: { children: ReactNode; required?: boolean }) {
  return (
    <span className="text-125 font-medium text-[#2B2D31]">
      {children}
      {required && <span className="text-danger"> *</span>}
    </span>
  );
}
