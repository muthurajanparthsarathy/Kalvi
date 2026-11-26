'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Button, CreatedStamp, ErrorState, Field, Input, OptionCard, Select, SkeletonLines, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { CurriculumEditor, SectionCard } from '@/components/regulations/CurriculumEditor';
import { NextStep } from '@/components/regulations/parts';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { creditCheck, downloadCurriculumSample, fmtCredits, rowProblems, sumOf, semesterCredits, SOURCE_LABEL, type Course, type Curriculum, type OfficialListing, type OfficialProgramme, type OfficialRegulation, type ReadResult, type RegulationsData, type Source } from '@/lib/regulations';

type Way = 'OFFICIAL' | 'PDF' | 'EXCEL' | 'COPY' | 'MANUAL';
type Got = { source: Source; programme: string | null; sourceUrl: string | null; fileName: string | null; fingerprint: string | null; etag: string | null; statedCredits: number | null; statedTotals: Record<string, number>; semesterCount: number; pages: number | null; syllabi?: number; courses: Course[]; from?: string };

export default function AddCurriculumPage() {
  return (
    <Suspense>
      <AddCurriculum />
    </Suspense>
  );
}

/** Add one department's curriculum to a regulation: ① department ② where it comes from ③ check the list → Save. */
function AddCurriculum() {
  const { id } = useParams<{ id: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['regulations'], queryFn: () => api.get<RegulationsData>('/regulations') });
  const reg = q.data?.items.find((r) => r.id === id);
  const levels = reg?.level === 'PG' ? ['PG'] : ['UG', 'Integrated'];
  const depts = useMemo(() => (q.data?.departments ?? []).filter((d) => levels.includes(d.degree.level)), [q.data, levels.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const has = new Set(reg?.curricula.map((c) => c.departmentId).filter(Boolean));

  const [deptId, setDeptId] = useState(params.get('dept') ?? '');
  const [programme, setProgramme] = useState('');
  const [way, setWay] = useState<Way>('OFFICIAL');
  const [got, setGot] = useState<Got | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [open, setOpen] = useState<Set<number>>(new Set([1, 2]));
  const [saved, setSaved] = useState<{ id: string } | null>(null);
  const [err, setErr] = useState<Record<string, string>>({});
  const dept = depts.find((d) => d.id === deptId);
  const isAU = reg?.body === 'UNIVERSITY' && /anna/i.test(reg.authority);

  useEffect(() => {
    if (reg && !isAU && way === 'OFFICIAL') setWay('PDF');
  }, [reg, isAU, way]);
  // A department that already has this regulation's curriculum can't be picked again.
  useEffect(() => {
    if (!q.data || !reg || saved) return;
    if (deptId && has.has(deptId)) setDeptId('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q.data, reg]);
  useEffect(() => {
    if (dept && !programme) setProgramme(`${dept.degree.shortName} ${dept.name.replace(/&/g, 'and')}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dept]);

  const take = (r: Got) => {
    setGot(r);
    setCourses(r.courses);
    if (r.programme) setProgramme(r.programme);
    setOpen(new Set([3]));
    setErr({});
  };

  const problems = useMemo(() => rowProblems(courses), [courses]);
  const toFix = problems.filter((p) => p.some((x) => x.tone === 'error')).length;
  const totals = useMemo(() => semesterCredits(courses), [courses]);
  const credits = Object.values(totals).reduce((a, b) => a + b, 0);
  const check = got ? creditCheck(credits, got.statedCredits, sumOf(got.statedTotals)) : null;
  const offSems = got ? Object.entries(got.statedTotals).filter(([k, v]) => Math.abs((totals[Number(k)] ?? 0) - v) > 0.01).length : 0;
  const ready = !!deptId && programme.trim().length >= 2 && courses.length > 0 && toFix === 0;
  const semesterCount = Math.max(got?.semesterCount ?? 0, (dept?.degree.durationYears ?? 4) * 2);

  // Leaving with a read list that isn't saved: ask first.
  useEffect(() => {
    if (!courses.length || saved) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [courses.length, saved]);

  const save = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>(`/regulations/${id}/curricula`, {
        departmentId: deptId || null,
        programme: programme.trim(),
        source: got?.source ?? 'MANUAL',
        sourceUrl: got?.sourceUrl ?? null,
        fileName: got?.fileName ?? null,
        fingerprint: got?.fingerprint ?? null,
        etag: got?.etag ?? null,
        statedCredits: got?.statedCredits ?? null,
        statedTotals: got && Object.keys(got.statedTotals).length ? got.statedTotals : null,
        semesterCount,
        courses,
      }),
    onSuccess: (r) => {
      setSaved(r);
      toast({ message: `${dept?.code ?? 'The'} ${reg?.code} curriculum saved` });
      void qc.invalidateQueries({ queryKey: ['regulations'] });
    },
    onError: (e: Error) => {
      if (e instanceof ApiError) {
        const fe = e.fieldErrors;
        const field = (e.details as { field?: string } | null)?.field;
        setErr(Object.keys(fe).length ? fe : field ? { [field]: e.message } : { _: e.message });
        if (fe.departmentId || field === 'departmentId') setOpen((o) => new Set([...o, 1]));
      }
      toast({ message: e.message, tone: 'error' });
    },
  });

  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!q.data) return <div className="p-6"><SkeletonLines rows={10} /></div>;
  if (!reg) return <ErrorState message="This regulation isn’t here any more." />;

  const nextDept = depts.find((d) => d.id !== deptId && !has.has(d.id));
  const flip = (n: number) => setOpen((o) => (o.has(n) ? new Set([...o].filter((x) => x !== n)) : new Set([...o, n])));

  return (
    <div className="flex h-[calc(var(--app-h)-18px)] flex-col bg-white">
      <PageBar crumbs={['Institution', { label: 'Regulations', href: '/regulations' }, { label: reg.code, href: `/regulations?r=${reg.id}` }, 'Add curriculum']} />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_320px] max-[1180px]:grid-cols-1 max-[1180px]:overflow-y-auto">
        <div className="min-h-0 min-w-0 overflow-y-auto bg-subtle max-[1180px]:overflow-visible">
          <div className="mx-auto flex max-w-[1240px] flex-col gap-3 px-6 pb-12 pt-4 max-[900px]:px-3">
            <div className="flex min-h-[26px] items-center gap-3 text-12 text-ink-3">
              <span>Add a department’s {reg.code} curriculum — nothing is saved until you check the list.</span>
              <CreatedStamp live className="ml-auto" />
            </div>
            <SectionCard n={1} title="Department" hint={dept ? `${dept.code} · ${dept.name} · ${programme}` : `Which department’s ${reg.code} curriculum is this?`} state={dept ? 'Done' : 'To pick'} tone={dept ? 'done' : 'todo'} open={open.has(1)} onToggle={() => flip(1)}>
              <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 px-[18px] pb-[18px] pt-3.5 max-[700px]:grid-cols-1">
                <Field label="Department" required error={err.departmentId}>
                  {(fid) => (
                    <Select id={fid} value={deptId} onChange={(e) => ((setDeptId(e.target.value), setProgramme('')))} invalid={!!err.departmentId}>
                      <option value="">Choose a department</option>
                      {depts.map((d) => (
                        <option key={d.id} value={d.id} disabled={has.has(d.id)}>
                          {`${d.degree.shortName} · ${d.code} · ${d.name}${has.has(d.id) ? ` · already has its ${reg.code}` : ''}`}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Programme name" required error={err.programme} help="As the university prints it — filled in from the PDF">
                  {(fid) => <Input id={fid} value={programme} onChange={(e) => setProgramme(e.target.value)} placeholder="B.E. Computer Science and Engineering" />}
                </Field>
              </div>
            </SectionCard>

            <SectionCard
              n={2}
              title="Where it comes from"
              hint={got ? `${got.from ?? SOURCE_LABEL[got.source]}${got.fileName ? ` · ${got.fileName}` : ''}${got.pages ? ` · ${got.pages} pages` : ''}` : isAU ? 'Anna University’s site, a PDF, Excel, a copy, or type it in' : 'A PDF, Excel, a copy, or type it in'}
              state={got ? 'Read' : 'To do'}
              tone={got ? 'done' : 'todo'}
              open={open.has(2)}
              onToggle={() => flip(2)}
            >
              <Source reg={reg} data={q.data} way={way} setWay={setWay} dept={dept} onGot={take} />
            </SectionCard>

            <SectionCard
              n={3}
              title="Check the list"
              hint={got ? `${courses.length} courses · ${fmtCredits(credits)} credits${toFix ? ` · ${toFix} to fix` : ''}` : 'Appears once the curriculum is read'}
              state={!got ? undefined : toFix ? `${toFix} to fix` : 'Ready'}
              tone={!got ? 'wait' : toFix ? 'bad' : 'done'}
              open={open.has(3) && !!got}
              onToggle={() => got && flip(3)}
            >
              <div className="flex flex-col gap-3 px-[18px] pb-[18px] pt-3.5">
                {got && got.source !== 'MANUAL' && got.source !== 'COPY' && (
                  <p className="text-12 text-ink-3">
                    Read from the {got.source === 'EXCEL' ? 'file' : 'PDF'} — compare codes and credits with it before saving. Click a row to change it; rows in red must be fixed.
                    {got.syllabi ? ` The syllabus of ${got.syllabi} ${got.syllabi === 1 ? 'course' : 'courses'} was read too — ⋯ → Course details shows it.` : ''}
                    {got.sourceUrl && (
                      <>
                        {' '}
                        <a href={got.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-link hover:underline underline-offset-2">
                          Open the PDF <Icon name="external" size={11} />
                        </a>
                      </>
                    )}
                  </p>
                )}
                <CurriculumEditor courses={courses} onChange={setCourses} semesterCount={semesterCount} statedTotals={got?.statedTotals} />
              </div>
            </SectionCard>
          </div>
        </div>

        {/* Summary + Save, fixed on the right */}
        <aside className="flex min-h-0 flex-col border-l border-line bg-white max-[1180px]:border-l-0 max-[1180px]:border-t">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            <div className="flex flex-col gap-0.5">
              <span className="text-12 font-medium text-ink-3">Adding to</span>
              <span className="text-13 font-medium text-ink">
                {reg.code} · {reg.name}
              </span>
              <span className="text-12 text-ink-3">{reg.authority}</span>
            </div>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-3 border-t border-line-soft pt-3.5">
              <Stat label="Department" value={dept?.code ?? '—'} />
              <Stat label="Semesters" value={got ? String(Object.keys(totals).length) : '—'} />
              <Stat label="Courses" value={got ? String(courses.filter((c) => c.semester != null).length) : '—'} />
              <Stat label="In elective lists" value={got ? String(courses.filter((c) => c.semester == null).length) : '—'} />
              <Stat label="With syllabus" value={got ? String(courses.filter((c) => c.syllabus).length) : '—'} />
            </dl>
            <div className="flex flex-col gap-1 border-t border-line-soft pt-3.5">
              <span className="text-12 font-medium text-ink-3">Credits</span>
              <span className="num text-22 font-semibold leading-tight text-ink">{got ? fmtCredits(credits) : '—'}</span>
              {check && <span className={cx('text-12', check.tone === 'off' ? 'font-medium text-danger' : check.tone === 'ok' ? 'text-accent-ink' : 'text-ink-3')}>{check.text}</span>}
              {offSems > 0 && <span className="text-12 font-medium text-danger">{offSems} {offSems === 1 ? 'semester doesn’t' : 'semesters don’t'} match the PDF</span>}
            </div>
            {toFix > 0 && (
              <p className="flex items-start gap-1.5 text-12 font-medium text-danger">
                <Icon name="warn" size={13} className="mt-px" />
                {toFix} {toFix === 1 ? 'row needs' : 'rows need'} a fix before saving
              </p>
            )}
            {err._ && <p className="text-12 text-danger">{err._}</p>}
          </div>
          <div className="flex shrink-0 flex-col gap-2 border-t border-line p-4">
            <Button variant="primary" size="lg" disabled={!ready} loading={save.isPending} onClick={() => save.mutate()} className={cx('w-full', ready && 'save-due')}>
              Save curriculum
            </Button>
            <span className="text-center text-12 text-ink-3">{!deptId ? 'Pick the department first' : !got ? 'Read the curriculum first' : toFix ? 'Fix the rows in red to save' : `${courses.length} courses go into ${dept?.code}’s ${reg.code} curriculum`}</span>
          </div>
        </aside>
      </div>

      {saved && (
        <NextStep
          title={`${dept?.code ?? 'Curriculum'} · ${reg.code} saved`}
          description={nextDept ? `Next, add ${nextDept.code}’s curriculum — now or later.` : 'Every department has its curriculum now.'}
          steps={[
            { label: 'Regulation', detail: `${reg.code} · ${reg.name}`, done: true },
            { label: `${dept?.code ?? 'This'} curriculum`, detail: `${courses.length} courses · ${fmtCredits(credits)} credits`, done: true },
            ...(got?.source === 'OFFICIAL' ? [{ label: 'Kept up to date', detail: 'Kalvi checks Anna University every night and tells you what changed', done: true }] : []),
            ...(nextDept ? [{ label: `${nextDept.code} curriculum`, detail: nextDept.name }] : []),
          ]}
          onLater={() => router.push(`/regulations?r=${reg.id}`)}
          primary={
            nextDept
              ? {
                  label: `Add ${nextDept.code} now`,
                  run: () => {
                    setSaved(null);
                    setGot(null);
                    setCourses([]);
                    setProgramme('');
                    setDeptId(nextDept.id);
                    setOpen(new Set([1, 2]));
                    router.replace(`/regulations/${reg.id}/add?dept=${nextDept.id}`, { scroll: false });
                  },
                }
              : { label: 'Open the regulation', run: () => router.push(`/regulations?r=${reg.id}`) }
          }
        />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-12 text-ink-3">{label}</dt>
      <dd className="num text-15 font-semibold text-ink">{value}</dd>
    </div>
  );
}

// ───────────────────────────── ② where it comes from ─────────────────────────────

const STAGES = {
  OFFICIAL: ['Downloading from Anna University', 'Reading the semester tables', 'Reading each course’s syllabus', 'Checking the totals'],
  PDF: ['Uploading the PDF', 'Reading the semester tables', 'Reading each course’s syllabus', 'Checking the totals'],
  EXCEL: ['Uploading the file', 'Reading the rows', 'Checking'],
} as const;

function Source({ reg, data, way, setWay, dept, onGot }: { reg: RegulationsData['items'][number]; data: RegulationsData; way: Way; setWay: (w: Way) => void; dept?: RegulationsData['departments'][number]; onGot: (g: Got) => void }) {
  const isAU = reg.body === 'UNIVERSITY' && /anna/i.test(reg.authority);
  const ways: Array<{ key: Way; title: string; hint: string }> = [
    ...(isAU ? [{ key: 'OFFICIAL' as Way, title: 'Anna University’s site', hint: 'Pick the programme — Kalvi reads the official PDF and keeps watching it' }] : []),
    { key: 'PDF', title: 'Upload a PDF', hint: 'The curriculum PDF from the university or your Board of Studies' },
    { key: 'EXCEL', title: 'Upload Excel or CSV', hint: 'Fill in our sample — one row per course' },
    { key: 'COPY', title: 'Copy another curriculum', hint: 'Start from one already here and change what’s new' },
    { key: 'MANUAL', title: 'Type it in', hint: 'Start with empty semesters' },
  ];
  const [stage, setStage] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const read = useMutation({
    mutationFn: (input: { url: string } | { file: File }) => {
      setStage(0);
      const last = STAGES[way === 'OFFICIAL' ? 'OFFICIAL' : way === 'EXCEL' ? 'EXCEL' : 'PDF'].length - 1;
      timer.current = setInterval(() => setStage((s) => Math.min(s + 1, last)), 1600);
      if ('url' in input) return api.post<ReadResult>('/regulations/read', { url: input.url });
      const fd = new FormData();
      fd.append('file', input.file);
      return api.upload<ReadResult>('/regulations/read', fd);
    },
    onSettled: () => timer.current && clearInterval(timer.current),
    onSuccess: (r, input) => onGot({ ...r, from: 'url' in input ? 'Anna University’s site' : undefined }),
  });
  const stages = STAGES[way === 'OFFICIAL' ? 'OFFICIAL' : way === 'EXCEL' ? 'EXCEL' : 'PDF'];

  return (
    <div className="flex flex-col gap-4 px-[18px] pb-[18px] pt-3.5">
      <div className="grid grid-cols-2 gap-2 max-[760px]:grid-cols-1" role="radiogroup" aria-label="Where it comes from">
        {ways.map((w) => (
          <OptionCard key={w.key} selected={way === w.key} onSelect={() => (setWay(w.key), read.reset())}>
            <span className="flex min-w-0 flex-col">
              <span className="text-13 font-medium text-ink">{w.title}</span>
              <span className="text-12 text-ink-3">{w.hint}</span>
            </span>
          </OptionCard>
        ))}
      </div>

      {read.isPending ? (
        <ol className="flex flex-col gap-2 rounded-10 border border-line bg-white p-4" aria-live="polite">
          {stages.map((s, i) => (
            <li key={s} className={cx('flex items-center gap-2.5 text-13', i < stage ? 'text-ink-3' : i === stage ? 'font-medium text-ink' : 'text-ink-4')}>
              <span className={cx('flex h-5 w-5 items-center justify-center rounded-full', i < stage ? 'bg-accent text-white' : i === stage ? 'border-2 border-ink border-t-transparent motion-safe:animate-spin' : 'border border-control')}>{i < stage && <Icon name="check" size={11} strokeWidth={2.6} />}</span>
              {s}
            </li>
          ))}
        </ol>
      ) : (
        <>
          {read.isError && (
            <p className="flex items-start gap-1.5 text-12 font-medium text-danger">
              <Icon name="warn" size={13} className="mt-px" />
              {(read.error as Error).message}
            </p>
          )}
          {way === 'OFFICIAL' && <OfficialPicker reg={reg} dept={dept} onRead={(url) => read.mutate({ url })} />}
          {(way === 'PDF' || way === 'EXCEL') && <Drop way={way} onFile={(file) => read.mutate({ file })} />}
          {way === 'COPY' && <CopyPicker data={data} reg={reg} onGot={onGot} />}
          {way === 'MANUAL' && (
            <div>
              <Button variant="primary" icon="plus" onClick={() => onGot({ source: 'MANUAL', programme: null, sourceUrl: null, fileName: null, fingerprint: null, etag: null, statedCredits: null, statedTotals: {}, semesterCount: (dept?.degree.durationYears ?? 4) * 2, pages: null, courses: [] })}>
                Start with empty semesters
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const norm = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/\b(b\.?\s?e|b\.?\s?tech|m\.?\s?e|m\.?\s?tech|engineering)\b\.?/g, ' ').replace(/[^a-z]+/g, ' ').trim();

/** Anna University's programmes for this regulation — searchable, grouped as the site groups them; the department's own is suggested. */
function OfficialPicker({ reg, dept, onRead }: { reg: RegulationsData['items'][number]; dept?: RegulationsData['departments'][number]; onRead: (url: string) => void }) {
  const [listUrl, setListUrl] = useState(reg.sourceUrl ?? '');
  const regs = useQuery({ queryKey: ['regulations', 'official'], queryFn: () => api.get<{ items: OfficialRegulation[] }>('/regulations/official'), enabled: !reg.sourceUrl, staleTime: 3600_000, retry: 1 });
  const list = useQuery({ queryKey: ['regulations', 'listing', listUrl], queryFn: () => api.get<OfficialListing>('/regulations/official/listing', { url: listUrl }), enabled: !!listUrl, staleTime: 3600_000, retry: 1 });
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<OfficialProgramme | null>(null);
  const items = list.data?.programmes ?? [];
  // Suggest the programme whose name matches the department best.
  useEffect(() => {
    if (!dept || !items.length) return;
    const want = norm(dept.name);
    const best = items.filter((p) => norm(p.title) === want)[0] ?? items.find((p) => norm(p.title).startsWith(want)) ?? null;
    if (best) setPick(best);
  }, [dept, items]);
  const needle = q.trim().toLowerCase();
  const shown = items.filter((p) => !needle || `${p.title} ${p.faculty ?? ''}`.toLowerCase().includes(needle));
  const sections = [...new Set(shown.map((p) => p.section ?? ''))];

  if (!listUrl)
    return (
      <Field label="Which of Anna University’s regulations?" help="This regulation has no official page saved — pick it to see its programmes">
        {(id) => (
          <Select id={id} value="" onChange={(e) => setListUrl(e.target.value)} disabled={!regs.data}>
            <option value="">{regs.isError ? 'Anna University’s site isn’t answering' : regs.data ? 'Choose' : 'Loading…'}</option>
            {regs.data?.items
              .filter((o) => o.level === reg.level)
              .map((o) => (
                <option key={o.key} value={o.url}>
                  {o.label}
                </option>
              ))}
          </Select>
        )}
      </Field>
    );
  if (list.isError) return <p className="text-12 text-danger">Anna University’s site isn’t answering right now — try again in a while, or upload the PDF instead.</p>;
  if (!list.data) return <SkeletonLines rows={5} />;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-[320px] max-w-full">
          <Icon name="search" size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find among ${items.length} programmes`} aria-label="Find a programme" className="h-8! pl-8! text-13!" />
        </div>
        <span className="text-12 text-ink-3">{list.data.heading ?? 'Anna University · Curricula & Syllabi'}</span>
      </div>
      <div className="max-h-[300px] overflow-y-auto rounded-10 border border-card bg-white" role="radiogroup" aria-label="Programme">
        {sections.map((sec) => {
          const mine = shown.filter((p) => (p.section ?? '') === sec);
          const faculties = [...new Set(mine.map((p) => p.faculty ?? ''))];
          return (
            <div key={sec}>
              {sections.length > 1 && <div className="sticky top-0 z-[1] border-b border-line bg-subtle px-3 py-1.5 text-12 font-medium text-ink-2">{sec || 'Programmes'}</div>}
              {faculties.map((f) => (
                <div key={f}>
                  {f && <div className="px-3 pb-1 pt-2.5 text-115 font-medium text-group">{f}</div>}
                  {mine
                    .filter((p) => (p.faculty ?? '') === f)
                    .map((p) => {
                      const on = pick?.url === p.url;
                      return (
                        <button key={p.url} type="button" role="radio" aria-checked={on} onClick={() => setPick(p)} className={cx('flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-13 transition-colors', on ? 'bg-accent-row font-medium text-ink' : 'text-ink-2 hover:bg-hover')}>
                          <span className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-[1.5px]', on ? 'border-accent bg-accent text-white' : 'border-check')}>{on && <Icon name="check" size={9} strokeWidth={3} />}</span>
                          <span className="min-w-0 flex-1 truncate">{p.title}</span>
                        </button>
                      );
                    })}
                </div>
              ))}
            </div>
          );
        })}
        {!shown.length && <p className="px-3 py-3 text-12 text-ink-3">No programme matches “{q}”.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" icon="download" disabled={!pick} onClick={() => pick && onRead(pick.url)}>
          Read the curriculum
        </Button>
        {pick && <span className="min-w-0 truncate text-12 text-ink-3">{pick.title}</span>}
      </div>
    </div>
  );
}

function Drop({ way, onFile }: { way: 'PDF' | 'EXCEL'; onFile: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const accept = way === 'PDF' ? '.pdf,application/pdf' : '.xlsx,.csv';
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0];
          if (f) onFile(f);
        }}
        className={cx('flex flex-col items-center gap-1.5 rounded-10 border border-dashed px-6 py-8 text-13 transition-colors', over ? 'border-accent bg-accent-row text-ink' : 'border-control-hover bg-white text-ink-3 hover:border-ink-4')}
      >
        <Icon name="upload" size={20} />
        <span className="font-medium text-ink">{way === 'PDF' ? 'Drop the curriculum PDF here, or choose it' : 'Drop the filled-in sample here, or choose it'}</span>
        <span className="text-12">{way === 'PDF' ? 'The semester tables and each course’s syllabus are read' : 'Excel (.xlsx) or CSV'}</span>
      </button>
      <input ref={input} type="file" accept={accept} className="hidden" onChange={(e) => (e.target.files?.[0] && onFile(e.target.files[0]), (e.target.value = ''))} />
      {way === 'EXCEL' && (
        <button type="button" onClick={() => downloadCurriculumSample()} className="inline-flex items-center gap-1.5 self-start text-12 font-medium text-link hover:underline underline-offset-2">
          <Icon name="download" size={12} />
          Download the Excel sample
        </button>
      )}
    </div>
  );
}

function CopyPicker({ data, reg, onGot }: { data: RegulationsData; reg: RegulationsData['items'][number]; onGot: (g: Got) => void }) {
  const [id, setId] = useState('');
  const options = data.items.flatMap((r) => r.curricula.map((c) => ({ id: c.id, label: `${r.code} · ${data.departments.find((d) => d.id === c.departmentId)?.code ?? '—'} · ${c.programme}`, own: r.id === reg.id })));
  const load = useMutation({
    mutationFn: () => api.get<Curriculum>(`/curricula/${id}`),
    onSuccess: (c) =>
      onGot({
        source: 'COPY',
        programme: c.programme,
        sourceUrl: null,
        fileName: null,
        fingerprint: null,
        etag: null,
        statedCredits: null,
        statedTotals: {},
        semesterCount: c.semesterCount,
        pages: null,
        from: `Copied from ${c.regulation.code} · ${c.department?.code ?? c.programme}`,
        courses: c.courses.map(({ id: _id, ...x }) => ({ ...x, edited: false })),
      }),
  });
  if (!options.length) return <p className="text-12 text-ink-3">No curricula to copy yet — read one from a PDF or Excel first.</p>;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Copy from" className="min-w-[320px] flex-1">
        {(fid) => (
          <Select id={fid} value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Choose a curriculum</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Button variant="primary" disabled={!id} loading={load.isPending} onClick={() => load.mutate()}>
        Copy it
      </Button>
      {load.isError && <p className="w-full text-12 text-danger">{(load.error as Error).message}</p>}
    </div>
  );
}
