'use client';

/**
 * Placement Hub — the student's placement registration on one page: a step bar on the left (the four sections as
 * numbered steps — Basic details · Education · Professional · Certifications & resume — with progress on top and Save /
 * Submit at the foot) and the form across the rest of the width, under a one-line overview card that opens on demand
 * (status, dates, what's still to do). Drafts autosave (and restore after login); after submitting,
 * changes are saved explicitly and staff verify each document. Read-only (submitted, or the window is closed), every
 * field shows its value as plain text. ?edit=1 opens a submitted registration for editing; ?step=N opens at section N.
 * Last, "Your resume": templates that fill in from the registration as it stands, previewed and downloaded as a PDF.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button, ButtonLink, CreatedStamp, Dialog, ErrorState, Notice, Skeleton, Status, useConfirm, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { MY_PLACEMENT, StudentTabBar } from '@/components/placement/student';
import { AltEmailCard } from '@/components/placement/hub/AltEmailCard';
import { HUB_KEY, useViewDoc } from '@/components/placement/hub/hooks';
import { timeLeft, useWindowFlip } from '@/components/placement/hub/RegWindow';
import { BasicSection, CertificationsSection, EducationSection, ProfessionalSection, type StepProps } from '@/components/placement/hub/steps';
import { ResumeMaker } from '@/components/placement/hub/ResumeMaker';
import styles from '@/components/placement/hub/register.module.css';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { completionColor, LEVEL_LABEL, levelCgpa, REVIEW_TONE, schoolPercentage, type Doc, type Issue, type MyProfile, type Profile } from '@/lib/placementHub';
import { ME_KEY, useMe } from '@/lib/session';

type SectionNo = 1 | 2 | 3 | 4;
const SECTIONS: Array<{ n: SectionNo; id: string; title: string; hint: string }> = [
  { n: 1, id: 'reg-basic', title: 'Basic details', hint: 'Your college record, alternate email and personal details.' },
  { n: 2, id: 'reg-education', title: 'Education', hint: 'Each semester’s GPA, plus your 10th and 12th marks.' },
  { n: 3, id: 'reg-professional', title: 'Professional', hint: 'Internships, skills and projects.' },
  { n: 4, id: 'reg-certifications', title: 'Certifications & resume', hint: 'Certificates, assessment scores, links and your resume.' },
];
const sectionOf = (path: string): SectionNo => (path.startsWith('education') ? 2 : path.startsWith('professional') ? 3 : path.startsWith('certifications') || path.startsWith('resume') ? 4 : 1);

/** Where each "not filled in yet" item lives on the page. */
const ITEM_AT: Array<[RegExp, string]> = [
  [/^Alternate email/, 'identity.alternateEmail'],
  [/^Address/, 'basic.address'],
  [/^Date of birth/, 'basic.dob'],
  [/^Aadhaar/, 'basic.aadhaarNo'],
  [/^Profile summary/, 'basic.summary'],
  [/^PG /, 'education.pg'],
  [/^UG /, 'education.ug'],
  [/^Diploma /, 'education.diploma'],
  [/^SSLC/, 'education.sslc'],
  [/^HSSLC/, 'education.hslc'],
  [/^Skills/, 'professional.skills'],
  [/^Projects or internships/, 'professional.academicProjects'],
  [/^Certifications or assessments/, 'certifications.offline'],
  [/^LinkedIn/, 'certifications.links.linkedin'],
  [/^Resume/, 'resume'],
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const join = (xs: Array<string | false | null | undefined | 0>) => xs.filter(Boolean).join(' · ');

/** What a collapsed section shows instead of its fields — from the draft, so it follows typing. */
function summaryOf(n: SectionNo, v: Profile, d: MyProfile): string {
  if (n === 1) return join([d.identity.alternateEmail && 'Alternate email', v.basic.dob && `Born ${fmt.date(v.basic.dob)}`, v.basic.aadhaarNo && 'Aadhaar', v.basic.panNo && 'PAN', v.basic.address && 'Address', v.basic.summary && 'Profile summary']) || 'Nothing added yet';
  if (n === 2) {
    const e = v.education;
    const higher = (['pg', 'ug', 'diploma'] as const).filter((k) => e[k].applicable).map((k) => {
      const { cgpa } = levelCgpa(e[k].semesters, d.catalog.gpaScale);
      return `${LEVEL_LABEL[k]} ${cgpa != null ? `CGPA ${cgpa.toFixed(2)}` : plural(e[k].semesters.length, 'semester')}`;
    });
    const school = (k: 'hslc' | 'sslc', label: string) => {
      const pct = schoolPercentage(e[k]) || e[k].percentage;
      return e[k].applicable && `${label} ${pct ? `${pct}%` : 'marks needed'}`;
    };
    return join([...higher, school('hslc', '12th'), school('sslc', '10th')]) || 'Nothing added yet';
  }
  if (n === 3) {
    const pro = v.professional;
    const skills = pro.skills.programmingLanguages.length + pro.skills.tools.length + pro.skills.otherSkills.length + pro.skills.softSkills.length;
    return join([pro.internships.length && plural(pro.internships.length, 'internship'), skills && plural(skills, 'skill'), pro.academicProjects.length && plural(pro.academicProjects.length, 'academic project'), pro.otherProjects.length && plural(pro.otherProjects.length, 'other project')]) || 'Nothing added yet';
  }
  const c = v.certifications;
  const tests = c.employability.length + c.otherAssessments.length;
  const links = [c.links.linkedin, c.links.github, c.links.portfolio].filter(Boolean).length;
  const coding = Object.values(c.coding ?? {}).filter(Boolean).length;
  return join([c.offline.length && plural(c.offline.length, 'certification'), c.online.length && plural(c.online.length, 'course'), tests && plural(tests, 'assessment'), c.achievements.length && plural(c.achievements.length, 'achievement'), links && plural(links, 'link'), coding && plural(coding, 'coding profile'), d.documents.some((x) => x.field === 'resume') ? 'Resume uploaded' : 'No resume yet']);
}

export default function Register() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const view = useViewDoc();
  const { data: me } = useMe();
  const q = useQuery({
    queryKey: HUB_KEY,
    queryFn: () => api.get<MyProfile>('/placement/me/profile'),
    retry: false,
    // The registration window opens / closes at a set time — re-check so editing turns on (and off) by itself.
    refetchInterval: (x) => (x.state.data?.window.state === 'SCHEDULED' || x.state.data?.window.state === 'OPEN' ? 30_000 : false),
  });
  const d = q.data;
  useWindowFlip(d?.window, q.refetch);
  const [draft, setDraft] = useState<Profile | null>(null);
  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [closed, setClosed] = useState<Set<SectionNo>>(new Set());
  const [active, setActive] = useState<SectionNo>(1);
  const [allTodo, setAllTodo] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  // The overview card stays a single line until the student opens it — the form gets the room.
  const [overview, setOverview] = useState(false);
  const version = useRef(0);
  const pane = useRef<HTMLDivElement>(null);

  // First load: restore the saved draft and where the student was. ?edit=1 opens straight into editing, ?step=N at section N.
  useEffect(() => {
    if (!d || draft) return;
    setDraft(d.profile);
    const sp = new URLSearchParams(window.location.search);
    if (d.registration.state === 'SUBMITTED' && sp.get('edit') === '1' && d.canEdit) setEditing(true);
    if (d.registration.reviewStatus === 'CHANGES_REQUIRED') setEditing(true);
    const want = Number(sp.get('step'));
    const at = want >= 1 && want <= 4 ? want : d.registration.state === 'SUBMITTED' ? 1 : Math.min(4, Math.max(1, d.registration.step));
    if (at > 1) window.setTimeout(() => document.getElementById(SECTIONS[at - 1]!.id)?.scrollIntoView({ block: 'start' }), 80);
  }, [d, draft]);

  const submitted = d?.registration.state === 'SUBMITTED';
  const disabled = !d?.canEdit || (submitted && !editing);
  const ready = !!(d && draft);

  // The section in view (highlighted in the panel; saved so the draft reopens there).
  useEffect(() => {
    const el = pane.current;
    if (!ready || !el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const top = el.getBoundingClientRect().top;
        let cur: SectionNo = 1;
        for (const s of SECTIONS) {
          const node = document.getElementById(s.id);
          if (node && node.getBoundingClientRect().top - top <= el.getBoundingClientRect().height * 0.35) cur = s.n;
        }
        setActive(cur);
      });
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [ready]);

  const save = useMutation({
    mutationFn: (v: { profile: Profile; step: number; ver: number }) => api.put<MyProfile>('/placement/me/profile', { profile: v.profile, step: v.step }),
    onSuccess: (r, v) => {
      qc.setQueryData(HUB_KEY, r);
      if (v.ver === version.current) setDirty(false);
      void qc.invalidateQueries({ queryKey: MY_PLACEMENT });
      if (r.registration.reviewStatus === 'PENDING_VERIFICATION' && d?.registration.reviewStatus && ['VERIFIED', 'APPROVED'].includes(d.registration.reviewStatus)) {
        toast({ message: 'Saved — your registration went back to staff for review', tone: 'info' });
        void qc.invalidateQueries({ queryKey: ME_KEY });
      }
    },
    onError: (e: Error) => toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' }),
  });
  const saveNow = useCallback(async () => {
    if (!draft) return d;
    return save.mutateAsync({ profile: draft, step: active, ver: version.current });
  }, [draft, d, save, active]);

  // Drafts autosave a moment after typing stops. After submitting, changes are saved explicitly.
  useEffect(() => {
    if (!dirty || submitted || !draft || save.isPending) return;
    const t = setTimeout(() => void saveNow(), 1500);
    return () => clearTimeout(t);
  }, [dirty, draft, submitted, save.isPending, saveNow]);

  const set = useCallback((fn: (p: Profile) => void) => {
    setDraft((cur) => {
      if (!cur) return cur;
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    version.current++;
    setDirty(true);
  }, []);

  const upload = async (field: string, f: File) => {
    setBusy(field);
    try {
      if (dirty) await saveNow();
      const fd = new FormData();
      fd.append('field', field);
      fd.append('file', f);
      const r = await api.upload<MyProfile>('/placement/me/documents', fd);
      qc.setQueryData(HUB_KEY, r);
      toast({ message: `${f.name} uploaded` });
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    } finally {
      setBusy(null);
    }
  };
  const removeDoc = async (doc: Doc) => {
    if (!(await confirm({ title: 'Remove this file?', body: 'The uploaded file is deleted — upload it again if you need it.', action: 'Remove' }))) return;
    try {
      qc.setQueryData(HUB_KEY, await api.del<MyProfile>(`/placement/me/documents/${doc.id}`));
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    }
  };

  // ── Jumping to a field or a section ──
  const openSection = (n: SectionNo, then: () => void) => {
    if (closed.has(n)) {
      setClosed((c) => {
        const x = new Set(c);
        x.delete(n);
        return x;
      });
      window.setTimeout(then, 60);
    } else then();
  };
  const find = (path: string) => {
    for (let p = path; p; p = p.includes('.') ? p.slice(0, p.lastIndexOf('.')) : '') {
      const el = document.querySelector<HTMLElement>(`[data-path="${CSS.escape(p)}"]`);
      if (el) return el;
    }
    return null;
  };
  /** Scroll a field into view, glow once, and put the cursor in it (or the first problem inside it). */
  const reveal = (el: HTMLElement) => {
    // A field is centred; anything taller than most of the screen (a whole group or section) lines up at the top.
    const tall = el.getBoundingClientRect().height > (pane.current?.getBoundingClientRect().height ?? window.innerHeight) * 0.6;
    el.scrollIntoView({ behavior: 'smooth', block: tall ? 'start' : 'center' });
    const flash = styles.flash!;
    el.classList.remove(flash);
    void el.offsetWidth;
    el.classList.add(flash);
    window.setTimeout(() => el.classList.remove(flash), 1500);
    window.setTimeout(() => {
      const target = el.matches('input, select, textarea') ? el : (el.querySelector<HTMLElement>('[aria-invalid="true"]') ?? el.querySelector<HTMLElement>('input:not([type="file"]):not(:disabled), select, textarea, [role="switch"]'));
      target?.focus({ preventScroll: true });
    }, 380);
  };
  const jump = (path: string | null, n: SectionNo) =>
    openSection(n, () => {
      const el = (path && find(path)) || document.getElementById(SECTIONS[n - 1]!.id);
      if (el) reveal(el);
    });
  const goSection = (n: SectionNo) => openSection(n, () => document.getElementById(SECTIONS[n - 1]!.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  const toTop = () => pane.current?.scrollTo({ top: 0, behavior: 'smooth' });

  /** Problems block saving the step: show them, jump to the first. */
  const stopAt = (issues: Issue[]) => {
    const first = issues[0]!;
    setShowIssues(true);
    jump(first.path, first.step);
    toast({ message: issues.length === 1 ? first.message : `Fix ${issues.length} details first — starting with: ${first.message}`, tone: 'error' });
  };

  const submit = useMutation({
    mutationFn: () => api.post<MyProfile>('/placement/me/profile/submit'),
    onSuccess: (r) => {
      qc.setQueryData(HUB_KEY, r);
      setConfirmSubmit(false);
      setEditing(false);
      void qc.invalidateQueries({ queryKey: MY_PLACEMENT });
      void qc.invalidateQueries({ queryKey: ME_KEY });
      toTop();
      toast({ message: 'Registration submitted — your department checks it next' });
    },
    onError: (e: Error) => {
      setConfirmSubmit(false);
      setShowIssues(true);
      toast({ message: e.message, tone: 'error' });
    },
  });
  /** Save, check everything, then ask before submitting. */
  const trySubmit = async () => {
    const r = dirty ? await saveNow().catch(() => undefined) : d;
    if (!r) return;
    if (!r.identity.alternateEmail) {
      setShowIssues(true);
      jump('identity.alternateEmail', 1);
      toast({ message: 'Add your alternate email first — it’s needed to submit', tone: 'error' });
      return;
    }
    if (r.issues.length) return stopAt(r.issues);
    setConfirmSubmit(true);
  };
  /** Editing a submitted registration (not a rejected one): save and leave edit mode. */
  const finishEditing = async () => {
    const before = d?.registration.reviewStatus;
    const r = dirty ? await saveNow().catch(() => undefined) : d;
    if (!r) return;
    if (r.issues.length) return stopAt(r.issues);
    setEditing(false);
    toTop();
    const backToReview = (before === 'VERIFIED' || before === 'APPROVED') && r.registration.reviewStatus === 'PENDING_VERIFICATION';
    toast({ message: backToReview ? 'Saved — your department reviews the changes before you’re back in the drive pool' : 'Changes saved', tone: backToReview ? 'info' : undefined });
  };
  const cancelEditing = () => {
    if (d) setDraft(d.profile);
    setDirty(false);
    setShowIssues(false);
    setEditing(false);
    toTop();
  };

  const issues = useMemo(() => d?.issues ?? [], [d?.issues]);
  const errMap = useMemo(() => new Map(issues.map((i) => [i.path, i.message])), [issues]);
  const docMap = useMemo(() => new Map((d?.documents ?? []).map((x) => [x.field, x])), [d?.documents]);

  // ── Not registering, or registration not open yet ──
  const shell = (body: ReactNode) => (
    <div className={styles.screen}>
      <PageBar crumbs={['Placement', { label: 'My placement', href: '/me/placement' }, 'Registration']} />
      <div className="min-h-0 flex-1 overflow-y-auto">{body}</div>
      <StudentTabBar />
    </div>
  );
  const gate = (icon: IconName, title: string, text: ReactNode, action: ReactNode) =>
    shell(
      <div className={styles.gate}>
        <span className={styles.gateIcon}>
          <Icon name={icon} size={18} />
        </span>
        <h1>{title}</h1>
        <p>{text}</p>
        <div className="flex gap-2 pt-1">{action}</div>
      </div>,
    );
  if (q.isError) return shell(<ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />);
  if (!d || !draft) return shell(<RegisterSkeleton />);
  if (d.participation.status === 'NOT_DECIDED' || d.participation.status === 'NOT_INTERESTED') {
    const out = d.participation.status === 'NOT_INTERESTED';
    return gate(
      'bag',
      out ? 'You’re not taking part in placements' : 'Registration opens after you say you’re interested',
      out ? 'Change your preference from your profile to register.' : 'Choose “Interested” on your home screen first — then come back here.',
      <ButtonLink href={out ? '/me/profile' : '/me'} variant="primary">
        {out ? 'Change preference' : 'Go home'}
      </ButtonLink>,
    );
  }
  if (d.closedReason && d.registration.state === 'NOT_STARTED') {
    // Staff open registration for a set date and time — nothing to fill in before that.
    return gate(
      'calendar',
      d.window.state === 'SCHEDULED' ? 'Registration opens soon' : 'Registration isn’t open yet',
      <>
        {d.closedReason}
        {d.window.state === 'SCHEDULED' && d.window.opensAt && d.window.closesAt && (
          <>
            {' '}
            Open from <b className="font-semibold text-ink">{fmt.dayTime(d.window.opensAt)}</b> to <b className="font-semibold text-ink">{fmt.dayTime(d.window.closesAt)}</b>.
          </>
        )}
      </>,
      <ButtonLink href="/me/placement" variant="primary">
        Back to My placement
      </ButtonLink>,
    );
  }
  if (!d.canEdit && !submitted && !d.closedReason) {
    return gate('lock', 'Registration isn’t open for your account', 'Your access doesn’t include placement registration. Ask the placement cell to turn it on.', (
      <ButtonLink href="/me" variant="primary">
        Go home
      </ButtonLink>
    ));
  }

  const reg = d.registration;
  const stepProps: StepProps = {
    v: draft,
    set,
    err: (path) => (showIssues || !dirty ? errMap.get(path) : undefined),
    doc: (f) => docMap.get(f),
    upload: (f, file) => void upload(f, file),
    removeDoc: (x) => void removeDoc(x),
    view: (x) => void view(x),
    busy,
    catalog: d.catalog,
    identity: d.identity,
    derived: d.derived,
    disabled,
    alternate: <AltEmailCard identity={d.identity} disabled={!d.canEdit} />,
  };
  const rejected = d.documents.filter((x) => x.status === 'REJECTED');
  const shownIssues = showIssues || !dirty ? issues : [];
  const missing = d.completion.items.filter((x) => !x.done);
  const stateOf = (n: SectionNo) => {
    const bad = shownIssues.filter((i) => i.step === n).length;
    const todo = missing.filter((x) => x.step === n).length;
    return bad ? { tone: 'bad' as const, label: `${bad} to fix` } : todo ? { tone: 'todo' as const, label: `${todo} not filled` } : { tone: 'done' as const, label: 'Complete' };
  };
  const sectionsDone = SECTIONS.filter((s) => stateOf(s.n).tone === 'done').length;
  const allClosed = SECTIONS.every((s) => closed.has(s.n));
  const toggle = (n: SectionNo) =>
    setClosed((c) => {
      const x = new Set(c);
      if (x.has(n)) x.delete(n);
      else x.add(n);
      return x;
    });
  const rejectedFix = reg.reviewStatus === 'CHANGES_REQUIRED';
  const resubmit = submitted && rejectedFix;

  // ── What the panel's foot offers ──
  const saveLine = submitted ? (reg.submittedAt ? `Submitted ${fmt.dayTime(reg.submittedAt)}` : 'Submitted') : save.isPending ? 'Saving…' : dirty ? 'Unsaved changes' : reg.savedAt ? `Draft saved ${fmt.dayTime(reg.savedAt)}` : 'Not started yet';
  const saveShort = submitted ? (reg.submittedAt ? `Submitted ${fmt.day(reg.submittedAt)}` : 'Submitted') : save.isPending ? 'Saving…' : dirty ? 'Unsaved changes' : reg.savedAt ? `Saved ${fmt.day(reg.savedAt)}` : 'Not started yet';
  let primary: ReactNode = null;
  let secondary: ReactNode = null;
  let note = '';
  if (!submitted) {
    if (d.canEdit) {
      secondary = (
        <Button onClick={() => void saveNow()?.then(() => toast({ message: 'Draft saved' }))} loading={save.isPending && !submit.isPending}>
          Save draft
        </Button>
      );
      primary = (
        <Button size="lg" variant="primary" icon="check" className="flex-1" loading={submit.isPending} onClick={() => void trySubmit()}>
          Submit registration
        </Button>
      );
      note = 'Saved as you type. Submitting sends it to your department to verify.';
    } else note = 'Registration is closed — your draft is kept.';
  } else if (rejectedFix) {
    secondary = (
      <Button onClick={() => void saveNow()?.then(() => toast({ message: 'Changes saved' }))} loading={save.isPending && !submit.isPending} disabled={!d.canEdit}>
        Save
      </Button>
    );
    primary = (
      <Button size="lg" variant="primary" icon="check" className="flex-1" loading={submit.isPending} disabled={!d.canEdit} onClick={() => void trySubmit()}>
        Resubmit for review
      </Button>
    );
    note = 'Fix what staff asked for, then resubmit.';
  } else if (editing) {
    secondary = <Button onClick={cancelEditing}>Cancel</Button>;
    primary = (
      <Button size="lg" variant="primary" icon="check" className="flex-1" loading={save.isPending} disabled={!d.canEdit} onClick={() => void finishEditing()}>
        Save changes
      </Button>
    );
    note = 'Changing marks or adding a file sends it back to your department.';
  } else if (d.canEdit) {
    primary = (
      <Button size="lg" variant="primary" icon="edit" className="flex-1" onClick={() => setEditing(true)}>
        Edit registration
      </Button>
    );
    note = d.window.closesAt ? `You can make changes until ${fmt.dayTime(d.window.closesAt)}.` : 'You can update it while registration is open.';
  } else if (d.window.state === 'SCHEDULED' && d.window.opensAt) {
    primary = (
      <Button size="lg" variant="primary" icon="edit" className="flex-1" disabled title="The placement cell opens registration at this time">
        Editing opens {fmt.day(d.window.opensAt)}
      </Button>
    );
    note = `Registration opens ${fmt.dayTime(d.window.opensAt)}.`;
  } else note = 'Registration is closed for changes.';

  // Registration window, for the panel.
  const w = d.window;
  const windowLine =
    w.state === 'OPEN' && w.closesAt
      ? { tone: 'var(--color-ok)', live: true, text: `Open until ${fmt.dayTime(w.closesAt)}${me ? ` · ${timeLeft(w.closesAt, me.now)}` : ''}`, short: me ? `Open · ${timeLeft(w.closesAt, me.now)}` : `Open until ${fmt.day(w.closesAt)}` }
      : w.state === 'SCHEDULED' && w.opensAt
        ? { tone: 'var(--color-link)', live: false, text: `Registration opens ${fmt.dayTime(w.opensAt)}`, short: `Opens ${fmt.day(w.opensAt)}` }
        : w.state === 'CLOSED'
          ? { tone: 'var(--color-warn)', live: false, text: w.closesAt ? `Closed for changes on ${fmt.dayTime(w.closesAt)}` : 'Closed for changes', short: w.closesAt ? `Closed ${fmt.day(w.closesAt)}` : 'Closed' }
          : null;

  // Still to do: problems first, then what isn't filled in yet.
  const todo = [
    ...shownIssues.map((i) => ({ key: `i:${i.path}`, text: i.message, bad: true, go: () => jump(i.path, i.step), n: i.step })),
    ...missing.map((x) => ({ key: `m:${x.label}`, text: x.label, bad: false, go: () => jump(ITEM_AT.find(([re]) => re.test(x.label))?.[1] ?? null, x.step), n: x.step })),
  ];
  const TODO_MAX = 4;
  const todoShown = allTodo ? todo : todo.slice(0, TODO_MAX);

  const statusLabel = submitted ? reg.reviewLabel : reg.state === 'DRAFT' ? 'Draft' : 'Not started';

  return (
    <div className={styles.screen}>
      <PageBar crumbs={['Placement', { label: 'My placement', href: '/me/placement' }, 'Registration']} />
      <div className={styles.layout}>
        {/* Step bar — the four sections as steps (the one in view is highlighted), progress, and Save / Submit. */}
        <aside className={styles.steps} aria-label="Registration steps">
          <div className={styles.stepsBody}>
            <div className={styles.stepsHead}>
              <div className={styles.stepsTitle}>
                <b>{d.completion.percent}%</b>
                <span>complete</span>
                <small>
                  {d.completion.done} of {d.completion.total}
                </small>
              </div>
              <div className={styles.bar} role="progressbar" aria-valuenow={d.completion.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Registration completion">
                <span style={{ width: `${d.completion.percent}%`, background: completionColor(d.completion.percent) }} />
              </div>
            </div>
            <ol className={styles.stepList}>
              {SECTIONS.map((s) => {
                const st = stateOf(s.n);
                return (
                  <li key={s.n} className={cx(styles.stepItem, st.tone === 'done' && styles.stepItemDone)}>
                    <button type="button" onClick={() => goSection(s.n)} aria-current={active === s.n ? 'step' : undefined} className={cx(styles.step, active === s.n && styles.stepOn)}>
                      <span className={cx(styles.stepDot, st.tone === 'done' && styles.stepDotDone, st.tone === 'bad' && styles.stepDotBad)}>{st.tone === 'done' ? <Icon name="check" size={11} strokeWidth={3} /> : s.n}</span>
                      <span className={styles.stepText}>
                        <b>{s.title}</b>
                        <small className={st.tone === 'done' ? styles.stepStateDone : st.tone === 'bad' ? styles.stepStateBad : styles.stepStateTodo}>{st.label}</small>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <div className={styles.stepsTools}>
              <button type="button" className={styles.railLink} onClick={() => setClosed(allClosed ? new Set() : new Set(SECTIONS.map((s) => s.n)))}>
                {allClosed ? 'Expand all sections' : 'Collapse all sections'}
              </button>
            </div>
          </div>
          {(primary || secondary || note) && (
            <div className={styles.actions}>
              {primary}
              {secondary}
              {note && <p className={styles.actionNote}>{note}</p>}
            </div>
          )}
        </aside>

        <div ref={pane} className={styles.formPane}>
          <div className={styles.form}>
            {/* Overview — one line until opened: status, progress, dates, what's left. */}
            <section className={styles.overview} aria-label="Overview">
              <button type="button" className={styles.overviewBar} onClick={() => setOverview((o) => !o)} aria-expanded={overview} aria-controls="reg-overview">
                <Status tone={submitted ? REVIEW_TONE[reg.reviewStatus] : 'neutral'}>{statusLabel}</Status>
                <span className={styles.ovSep} />
                <span className={styles.ovItem}>
                  <b>{d.completion.percent}%</b> complete
                  <span className={styles.ovMini}>
                    <span style={{ width: `${d.completion.percent}%`, background: completionColor(d.completion.percent) }} />
                  </span>
                </span>
                <span className={cx(styles.ovSep, styles.ovHideMd)} />
                <span className={cx(styles.ovItem, styles.ovHideMd)}>
                  <Icon name={submitted ? 'check' : 'history'} size={12} />
                  <span className={styles.ovShrink}>{saveShort}</span>
                </span>
                {windowLine && (
                  <>
                    <span className={cx(styles.ovSep, styles.ovHideSm)} />
                    <span className={cx(styles.ovItem, styles.ovHideSm)}>
                      <i className={cx(styles.dot, windowLine.live && styles.dotLive)} style={{ background: windowLine.tone, color: windowLine.tone }} />
                      <span className={styles.ovShrink} title={windowLine.text}>{windowLine.short}</span>
                    </span>
                  </>
                )}
                {todo.length > 0 && (
                  <>
                    <span className={styles.ovSep} />
                    <span className={cx(styles.ovItem, shownIssues.length ? styles.ovBad : styles.ovTodo)}>{shownIssues.length ? `${shownIssues.length} to fix` : `${todo.length} still to do`}</span>
                  </>
                )}
                <span className={cx(styles.ovToggle, overview && styles.ovToggleOpen)}>
                  {overview ? 'Hide' : 'Overview'}
                  <Icon name="chevDown" size={14} />
                </span>
              </button>
              {overview && (
                <div id="reg-overview" className={styles.overviewBody}>
                  <div className={styles.ovCol}>
                    <span className={styles.ovLabel}>Progress</span>
                    <div className={styles.meter}>
                      <b>{d.completion.percent}%</b>
                      <span>complete</span>
                      <small>
                        {d.completion.done} of {d.completion.total}
                      </small>
                    </div>
                    <div className={styles.bar}>
                      <span style={{ width: `${d.completion.percent}%`, background: completionColor(d.completion.percent) }} />
                    </div>
                    <span className={styles.ovLabel}>{sectionsDone} of {SECTIONS.length} sections complete</span>
                  </div>
                  <div className={styles.ovCol}>
                    <span className={styles.ovLabel}>Status</span>
                    <div className={styles.statusMeta}>
                      <span className={styles.statusLine}>
                        <Icon name={submitted ? 'check' : 'history'} size={12} />
                        <span>{saveLine}</span>
                      </span>
                      {reg.createdAt ? <CreatedStamp at={reg.createdAt} /> : <CreatedStamp live />}
                      {/* Closed or not open yet: the reason says it all; otherwise when the window closes. */}
                      {!d.canEdit && d.closedReason ? (
                        <span className={styles.statusLine}>
                          <i className={styles.dot} style={{ background: windowLine?.tone ?? 'var(--color-warn)' }} />
                          <span>{d.closedReason}</span>
                        </span>
                      ) : (
                        windowLine && (
                          <span className={styles.statusLine}>
                            <i className={cx(styles.dot, windowLine.live && styles.dotLive)} style={{ background: windowLine.tone, color: windowLine.tone }} />
                            <span>{windowLine.text}</span>
                          </span>
                        )
                      )}
                    </div>
                  </div>
                  <div className={styles.ovCol}>
                    <span className={styles.ovLabel}>{shownIssues.length ? 'Fix before submitting' : 'Still to do'}</span>
                    {todo.length ? (
                      <>
                        <ul className={styles.todo}>
                          {todoShown.map((t) => (
                            <li key={t.key}>
                              <button type="button" onClick={t.go} className={styles.todoItem} title="Go to it">
                                <i className={styles.dot} style={{ background: t.bad ? 'var(--color-danger)' : 'var(--color-warn)' }} />
                                <span>{t.text}</span>
                                <small>{SECTIONS[t.n - 1]!.title}</small>
                              </button>
                            </li>
                          ))}
                        </ul>
                        {todo.length > TODO_MAX && (
                          <button type="button" className={styles.todoMore} onClick={() => setAllTodo((x) => !x)}>
                            {allTodo ? 'Show fewer' : `Show all ${todo.length}`}
                          </button>
                        )}
                      </>
                    ) : (
                      <p className={styles.allGood}>
                        <Icon name="check" size={10} strokeWidth={3} />
                        {submitted ? 'Everything is filled in.' : 'Everything is filled in — ready to submit.'}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </section>

            {rejectedFix && (
              <Notice tone="danger">
                <b className="font-semibold">Changes required.</b> {reg.reviewNote ?? 'Staff rejected one or more documents.'}
                {rejected.length > 0 && (
                  <ul className="mt-1 list-disc pl-5">
                    {rejected.map((x) => (
                      <li key={x.id}>
                        {x.label}: {x.remarks}
                      </li>
                    ))}
                  </ul>
                )}
              </Notice>
            )}
            {submitted && editing && (reg.reviewStatus === 'VERIFIED' || reg.reviewStatus === 'APPROVED') && (
              <Notice tone="warn">Adding a semester, changing marks or scores, or uploading a new file sends your approved registration back to your department. Skills, projects and links save straight away.</Notice>
            )}

            {SECTIONS.map((s) => {
              const open = !closed.has(s.n);
              const st = stateOf(s.n);
              return (
                <section key={s.n} id={s.id} className={cx(styles.section, open && styles.sectionOpen)} aria-labelledby={`${s.id}-title`}>
                  <div className={styles.sectionHead}>
                    <h2 className={styles.sectionHeading} id={`${s.id}-title`}>
                      <button type="button" onClick={() => toggle(s.n)} aria-expanded={open} aria-controls={`${s.id}-body`} title={open ? 'Collapse this section' : 'Expand this section'} className={styles.sectionToggle}>
                        <span className={cx(styles.sectionNo, st.tone === 'done' && styles.sectionNoDone, st.tone === 'bad' && styles.sectionNoBad)}>{st.tone === 'done' ? <Icon name="check" size={12} strokeWidth={2.6} /> : s.n}</span>
                        <span className={styles.sectionTitle}>
                          <span className={styles.sectionName}>{s.title}</span>
                          <span className={styles.sectionHint}>{open ? s.hint : summaryOf(s.n, draft, d)}</span>
                        </span>
                        <span className={cx(styles.state, st.tone === 'done' ? styles.stateDone : st.tone === 'bad' ? styles.stateBad : styles.stateTodo)}>{st.label}</span>
                        <Icon name="chevDown" size={15} className={cx(styles.chev, open && styles.chevOpen)} />
                      </button>
                    </h2>
                  </div>
                  <div id={`${s.id}-body`} className={styles.sectionBody} hidden={!open}>
                    {open && (
                      <>
                        {s.n === 1 && <BasicSection {...stepProps} />}
                        {s.n === 2 && <EducationSection {...stepProps} />}
                        {s.n === 3 && <ProfessionalSection {...stepProps} />}
                        {s.n === 4 && <CertificationsSection {...stepProps} />}
                      </>
                    )}
                  </div>
                </section>
              );
            })}
            <ResumeMaker profile={draft} identity={d.identity} college={me?.college?.name ?? ''} gpaScale={d.catalog.gpaScale} percent={d.completion.percent} />
          </div>
        </div>

        {/* Narrow screens: the main action stays at hand. */}
        {(primary || secondary) && (
          <div className={styles.mobileBar}>
            <span>
              {d.completion.percent}% complete{shownIssues.length ? ` · ${shownIssues.length} to fix` : ''}
            </span>
            {secondary}
            {primary}
          </div>
        )}
      </div>
      <StudentTabBar />

      <Dialog
        open={confirmSubmit}
        onClose={() => setConfirmSubmit(false)}
        title={resubmit ? 'Resubmit your registration?' : 'Submit your registration?'}
        description={`Your department checks your documents and marks next, then the placement cell approves you for drives.${w.state === 'OPEN' && w.closesAt ? ` You can still make changes until ${fmt.dayTime(w.closesAt)}.` : ''}`}
        footer={
          <>
            <Button onClick={() => setConfirmSubmit(false)}>Not yet</Button>
            <Button variant="primary" icon="check" loading={submit.isPending} onClick={() => submit.mutate()}>
              {resubmit ? 'Resubmit' : 'Submit registration'}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-2 text-13">
          <span className="flex items-center gap-2">
            <Icon name="check" size={13} className="text-ok" />
            {d.completion.percent}% complete · {plural(d.documents.length, 'document')} uploaded
          </span>
          {missing.length > 0 && <span className="text-ink-3">Not filled in yet (optional): {missing.map((x) => x.label).join(', ')}.</span>}
        </div>
      </Dialog>
    </div>
  );
}

function RegisterSkeleton() {
  return (
    <div className={styles.layout} aria-busy="true" aria-label="Loading your registration">
      <aside className={styles.steps}>
        <div className={cx(styles.stepsBody, 'gap-4')}>
          <Skeleton w="60%" h={20} />
          <Skeleton h={5} />
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-2.5 px-2">
              <Skeleton w={24} h={24} round />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton w="70%" h={11} />
                <Skeleton w="40%" h={9} />
              </div>
            </div>
          ))}
        </div>
      </aside>
      <div className={styles.formPane}>
        <div className={cx(styles.form, 'gap-3')}>
          <Skeleton h={48} className="rounded-14!" />
          <Skeleton h={220} className="rounded-14!" />
          <Skeleton h={64} className="rounded-14!" />
          <Skeleton h={64} className="rounded-14!" />
        </div>
      </div>
    </div>
  );
}
