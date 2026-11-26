'use client';

/**
 * The four parts of the student's registration, as the bodies of the page's numbered sections. Each part is a set of
 * groups (cards with a header bar) holding their own fields: Basic details = College record · Personal details · Identity
 * documents; Education = one card per qualification; Professional and Certifications = one card per kind of item.
 * Everything is optional unless marked; supplied values are validated on the server. Every field carries a data-path
 * anchor (the same path the server's issues use) so the side panel can jump straight to it.
 */
import { useRef, type ReactNode } from 'react';
import { Field, Input, Status, Toggle } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { cleared, empty, LEVEL_LABEL, levelCgpa, schoolPercentage, SEMESTER_TONE, semesterStatus, type Catalog, type Derived, type Doc, type Identity, type Level, type Profile, type Semester } from '@/lib/placementHub';
import { Block, ChipSet, Choice, Entry, FileSlot, full, Grid, HeadAdd, ReadValue, SelectIn, span2, TagInput, TextIn } from './fields';
import { CodingUsernames } from './CodingFields';
import { CODING_META } from '@/lib/coding';

/** Sites whose numbers are read from the student's username (Coding profiles) — not typed in as assessment scores. */
const READ_FROM_PROFILE = new Set(Object.values(CODING_META).map((m) => m.name.toLowerCase()));
import styles from './register.module.css';

export type StepProps = {
  v: Profile;
  /** Mutate a draft copy: set((p) => { p.basic.address = '…' }). */
  set: (fn: (p: Profile) => void) => void;
  err: (path: string) => string | undefined;
  doc: (field: string) => Doc | undefined;
  upload: (field: string, f: File) => void;
  removeDoc: (d: Doc) => void;
  view: (d: Doc) => void;
  busy: string | null;
  catalog: Catalog;
  identity: Identity;
  derived: Derived;
  disabled: boolean;
  /** Basic details: the alternate-email field. */
  alternate?: ReactNode;
};

/** Beside a list group's heading: "+ Add …" while editing; "None added" when read-only and empty. */
const listAction = (n: number, disabled: boolean, add: ReactNode) => (disabled ? (n ? undefined : <span className={styles.muted}>None added</span>) : add);

function Slot({ p, field, label, action, resume, size, path, className }: { p: StepProps; field: string; label?: ReactNode; action?: string; resume?: boolean; size?: 'sm' | 'md' | 'lg'; path?: string; className?: string }) {
  const d = p.doc(field);
  const rule = resume ? p.catalog.resume : p.catalog.upload;
  return (
    <FileSlot
      label={label}
      action={action}
      doc={d}
      accept={rule.accept}
      hint={rule.label}
      onUpload={(f) => p.upload(field, f)}
      onRemove={d ? () => p.removeDoc(d) : undefined}
      onView={p.view}
      disabled={p.disabled}
      busy={p.busy === field}
      size={size}
      path={path}
      className={className}
    />
  );
}

/** "Applicable" switch on an education group's header bar. */
function Applicable({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <span className={styles.switch}>
      {on ? 'Applicable' : 'Not applicable'}
      <Toggle label={`${label} applicable`} checked={on} onChange={onChange} />
    </span>
  );
}

// ───────────────────────────── 1 · Basic details ─────────────────────────────

export function BasicSection(p: StepProps) {
  const { v, set, err, identity: id, disabled } = p;
  const at = (path: string) => ({ path, error: err(path), disabled });
  return (
    <>
      <Block anchor="identity" title="College record" right={<span className={styles.muted} title="From your college account — ask your HOD to correct anything wrong">Read-only · from your college record</span>}>
        <Grid cols={4}>
          <ReadValue label="Name" value={`${id.name}${id.initial ? ` ${id.initial}` : ''}`} />
          <ReadValue label="Roll number" value={id.roll} mono />
          <ReadValue label="Degree · Department" value={[id.degreeShort || id.degree, id.department || id.departmentCode].filter(Boolean).join(' · ')} />
          <ReadValue label="Section · Batch" value={[id.section && `Section ${id.section}`, id.batch].filter(Boolean).join(' · ')} />
          <ReadValue className={span2} label="College email" value={id.email} />
          <ReadValue label="Phone" value={id.phone} mono />
          <ReadValue label="Gender" value={id.gender} />
        </Grid>
      </Block>

      <Block anchor="basic.personal" title="Personal details">
        {p.alternate}
        <Grid cols={3}>
          <TextIn {...at('basic.dob')} label="Date of birth" type="date" value={v.basic.dob} onChange={(x) => set((d) => void (d.basic.dob = x))} />
          <TextIn {...at('basic.address')} className={span2} label="Address" multiline rows={2} maxLength={500} placeholder="Door number, street, city, PIN code" value={v.basic.address} onChange={(x) => set((d) => void (d.basic.address = x))} />
        </Grid>
        <TextIn {...at('basic.summary')} label="Profile summary" multiline rows={3} maxLength={1500} placeholder="A few lines about you — your strengths and the kind of role you’re looking for." value={v.basic.summary} onChange={(x) => set((d) => void (d.basic.summary = x))} />
      </Block>

      <Block anchor="basic.ids" title="Identity documents">
        <Grid cols={2}>
          <TextIn {...at('basic.aadhaarNo')} label="Aadhaar number" mono inputMode="numeric" placeholder="12 digits" maxLength={14} value={v.basic.aadhaarNo} onChange={(x) => set((d) => void (d.basic.aadhaarNo = x.replace(/[^\d ]/g, '')))} />
          <Slot p={p} field="basic.aadhaar" label="Aadhaar card" action="Upload Aadhaar card" />
          <TextIn {...at('basic.panNo')} label="PAN number" mono placeholder="ABCDE1234F" maxLength={10} value={v.basic.panNo} onChange={(x) => set((d) => void (d.basic.panNo = x.toUpperCase()))} />
          <Slot p={p} field="basic.pan" label="PAN card" action="Upload PAN card" />
        </Grid>
      </Block>
    </>
  );
}

// ───────────────────────────── 2 · Education ─────────────────────────────

/** Short wording for the semester table; the full status shows on hover. */
const SEM_SHORT: Record<string, string> = { 'GPA & marksheet received': 'GPA + marksheet', 'Marks received': 'GPA only', 'Marksheet received': 'Marksheet only', 'Result awaited': 'Result awaited' };
const LEVEL_TITLE: Record<Level, string> = { pg: 'PG — postgraduate degree', ug: 'UG — undergraduate degree', diploma: 'Diploma' };

/** A semester table cell; on phones (no column headings) it shows its own small label. */
const Cell = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => (
  <span role="cell" data-label={label} className={cx(styles.semCell, className)}>
    {children}
  </span>
);

/** One row per semester: number, GPA, arrears, marksheet and the status that follows from them. */
function Semesters({ p, k }: { p: StepProps; k: Level }) {
  const { v, set, err, disabled, catalog } = p;
  const lv = v.education[k];
  const L = LEVEL_LABEL[k];
  const at = `education.${k}`;
  const { cgpa, counted } = levelCgpa(lv.semesters, catalog.gpaScale);
  const gpaOk = (g: string) => g.trim() !== '' && !Number.isNaN(Number(g)) && Number(g) >= 0 && Number(g) <= catalog.gpaScale;
  // The next semester can be added only once every semester so far has a valid GPA.
  const waiting = lv.semesters.findIndex((s) => !gpaOk(s.gpa));
  const nextSem = () => String(Math.max(0, ...lv.semesters.map((s) => Number(s.semNo) || 0)) + 1);
  const up = (i: number, fn: (s: Semester) => void) => set((d) => fn(d.education[k].semesters[i]!));
  const whole = (x: string) => x.replace(/\D/g, '').slice(0, 2);
  return (
    <div className={styles.sems} role="table" aria-label={`${L} semesters`}>
      <div role="row" className={cx(styles.semRow, styles.semHead, disabled && styles.semRead)}>
        <span role="columnheader">Semester</span>
        <span role="columnheader">
          GPA{!disabled && <span className={styles.req}> *</span>}
        </span>
        <span role="columnheader" title="Any arrears in this semester?">Arrears</span>
        <span role="columnheader">Current</span>
        <span role="columnheader">Total</span>
        <span role="columnheader">Marksheet</span>
        <span role="columnheader">Status</span>
        {!disabled && (
          <span role="columnheader">
            <span className="sr-only">Remove</span>
          </span>
        )}
      </div>
      {lv.semesters.map((s, i) => {
        const sp = `${at}.semesters.${i}`;
        const n = s.semNo || String(i + 1);
        const gpaErr = (s.gpa && !gpaOk(s.gpa) ? `GPA is between 0 and ${catalog.gpaScale}` : undefined) ?? err(`${sp}.gpa`);
        const errs = [err(`${sp}.semNo`), gpaErr, err(`${sp}.currentArrears`), err(`${sp}.totalArrears`)].filter(Boolean);
        const status = semesterStatus(s.gpa, !!p.doc(`edu.${k}.${s.uid}`));
        return (
          <div key={s.uid} role="row" data-path={sp} className={cx(styles.semRow, disabled && styles.semRead)}>
            <Cell label="Semester" className={styles.cNo}>
              {disabled ? <span className={styles.cell}>{n}</span> : <Input aria-label={`${L} semester ${i + 1}: semester number`} data-path={`${sp}.semNo`} mono inputMode="numeric" value={s.semNo} invalid={!!err(`${sp}.semNo`)} onChange={(e) => up(i, (x) => void (x.semNo = whole(e.target.value)))} />}
            </Cell>
            <Cell label="GPA" className={styles.cGpa}>
              {disabled ? (
                <span className={s.gpa ? styles.cell : styles.dash}>{s.gpa || '—'}</span>
              ) : (
                <Input
                  aria-label={`${L} semester ${n}: GPA`}
                  data-path={`${sp}.gpa`}
                  mono
                  inputMode="decimal"
                  placeholder={`0–${catalog.gpaScale}`}
                  value={s.gpa}
                  invalid={!!gpaErr}
                  onChange={(e) => up(i, (x) => void (x.gpa = e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 5)))}
                />
              )}
            </Cell>
            <Cell label="Arrears" className={styles.cArr}>
              {disabled ? <span className={styles.cell}>{s.hasArrear ? 'Yes' : 'No'}</span> : <Toggle label={`${L} semester ${n}: has arrears`} checked={s.hasArrear} onChange={(on) => up(i, (d) => void (d.hasArrear = on))} />}
            </Cell>
            <Cell label="Current" className={styles.cCur}>
              {!s.hasArrear ? (
                <span className={styles.dash}>—</span>
              ) : disabled ? (
                <span className={styles.cell}>{s.currentArrears || '0'}</span>
              ) : (
                <Input aria-label={`${L} semester ${n}: current semester arrears`} data-path={`${sp}.currentArrears`} mono inputMode="numeric" placeholder="0" value={s.currentArrears} invalid={!!err(`${sp}.currentArrears`)} onChange={(e) => up(i, (x) => void (x.currentArrears = whole(e.target.value)))} />
              )}
            </Cell>
            <Cell label="Total" className={styles.cTot}>
              {!s.hasArrear ? (
                <span className={styles.dash}>—</span>
              ) : disabled ? (
                <span className={styles.cell}>{s.totalArrears || '0'}</span>
              ) : (
                <Input aria-label={`${L} semester ${n}: total arrears`} data-path={`${sp}.totalArrears`} mono inputMode="numeric" placeholder="0" value={s.totalArrears} invalid={!!err(`${sp}.totalArrears`)} onChange={(e) => up(i, (x) => void (x.totalArrears = whole(e.target.value)))} />
              )}
            </Cell>
            <Cell label="Marksheet" className={styles.cFile}>
              <Slot p={p} field={`edu.${k}.${s.uid}`} size="sm" action="Upload" className="w-full" />
            </Cell>
            <Cell label="Status" className={styles.cStatus}>
              <Status tone={SEMESTER_TONE[status] ?? 'neutral'} title={`${status} — updates by itself`}>
                {SEM_SHORT[status] ?? status}
              </Status>
            </Cell>
            {!disabled && (
              <button type="button" onClick={() => set((d) => void d.education[k].semesters.splice(i, 1))} className={cx(styles.iconBtn, styles.iconDanger, styles.cDel)} title={`Remove semester ${n}`} aria-label={`Remove ${L} semester ${n}`}>
                <Icon name="trash" size={13} />
              </button>
            )}
            {errs.length > 0 && (
              <span className={styles.semErr} role="alert">
                {errs.join(' · ')}
              </span>
            )}
          </div>
        );
      })}
      {!lv.semesters.length && <div className={styles.semEmpty}>{disabled ? 'No semesters added.' : 'No semesters yet — add your first one.'}</div>}
      <div className={styles.semFoot}>
        {!disabled &&
          (waiting >= 0 ? (
            <span className={styles.semWait}>
              <Icon name="info" size={13} />
              Enter a valid GPA for semester {lv.semesters[waiting]!.semNo || waiting + 1} to add the next one.
            </span>
          ) : (
            lv.semesters.length < 16 && (
              <button type="button" className={styles.add} onClick={() => set((d) => void d.education[k].semesters.push(empty.semester(nextSem())))}>
                <Icon name="plus" size={12} />
                Add semester
              </button>
            )
          ))}
        <span className={styles.cgpa} aria-live="polite" title={catalog.cgpaMethod}>
          <span>Overall {L} CGPA</span>
          <b>{cgpa != null ? cgpa.toFixed(2) : '—'}</b>
          <small>{cgpa != null && counted < lv.semesters.length ? `${counted} of ${lv.semesters.length} semesters · ` : ''}out of {catalog.gpaScale}</small>
        </span>
      </div>
    </div>
  );
}

function HigherLevel({ p, k }: { p: StepProps; k: Level }) {
  const { v, set, err, disabled } = p;
  const lv = v.education[k];
  const L = LEVEL_LABEL[k];
  const at = `education.${k}`;
  const f = (key: 'collegeName' | 'degree' | 'department' | 'graduationYear') => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled, value: lv[key] });
  return (
    <Block
      anchor={at}
      title={LEVEL_TITLE[k]}
      off={!lv.applicable}
      meta={!lv.applicable && disabled ? 'Not applicable' : undefined}
      right={disabled ? undefined : <Applicable label={L} on={lv.applicable} onChange={(on) => set((d) => void (d.education[k].applicable = on))} />}
      after={<Semesters p={p} k={k} />}
    >
      <Grid cols={4}>
        <TextIn {...f('collegeName')} label="College name" onChange={(x) => set((d) => void (d.education[k].collegeName = x))} />
        <TextIn {...f('degree')} label="Degree" placeholder={k === 'diploma' ? 'Diploma in Engineering' : k === 'pg' ? 'M.E.' : 'B.E.'} onChange={(x) => set((d) => void (d.education[k].degree = x))} />
        <TextIn {...f('department')} label="Department" onChange={(x) => set((d) => void (d.education[k].department = x))} />
        <TextIn {...f('graduationYear')} label="Graduation year" mono inputMode="numeric" placeholder="2027" onChange={(x) => set((d) => void (d.education[k].graduationYear = x.replace(/\D/g, '').slice(0, 4)))} />
      </Grid>
    </Block>
  );
}

function SchoolLevel({ p, k }: { p: StepProps; k: 'hslc' | 'sslc' }) {
  const { v, set, err, disabled } = p;
  const sc = v.education[k];
  const n = k === 'hslc' ? '12th' : '10th';
  const at = `education.${k}`;
  const got = sc.marksObtained ?? '';
  const total = sc.totalMarks ?? '';
  const hasMarks = !!(got || total);
  // Percentage follows the marks; an older entry with only a percentage shows it until marks are entered.
  const pct = hasMarks ? schoolPercentage({ marksObtained: got, totalMarks: total }) : (sc.percentage ?? '');
  const over = got && total && Number(total) > 0 && Number(got) > Number(total) ? 'Can’t be more than the total marks' : undefined;
  const digits = (x: string) => x.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 6);
  const f = (key: 'schoolName' | 'yearOfPassing' | 'marksObtained' | 'totalMarks') => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
  return (
    <Block
      anchor={at}
      title={k === 'hslc' ? 'HSSLC — 12th' : 'SSLC — 10th'}
      off={!sc.applicable}
      meta={!sc.applicable && disabled ? 'Not applicable' : undefined}
      right={disabled ? undefined : <Applicable label={k === 'hslc' ? 'HSSLC (12th)' : 'SSLC (10th)'} on={sc.applicable} onChange={(on) => set((d) => void (d.education[k].applicable = on))} />}
    >
      <Grid cols={4}>
        <TextIn {...f('schoolName')} className={span2} label="School name" required value={sc.schoolName} onChange={(x) => set((d) => void (d.education[k].schoolName = x))} />
        <TextIn {...f('yearOfPassing')} label="Year of passing" required mono inputMode="numeric" placeholder="2023" value={sc.yearOfPassing} onChange={(x) => set((d) => void (d.education[k].yearOfPassing = x.replace(/\D/g, '').slice(0, 4)))} />
        {disabled ? (
          <ReadValue label="Percentage" value={pct ? `${pct}%` : ''} />
        ) : (
          <div className={styles.stack}>
            <span className={styles.fieldLabel}>
              Percentage <small>· calculated</small>
            </span>
            <div className={styles.calc} aria-live="polite">
              {pct ? (
                <>
                  <b>{pct}%</b>
                  {hasMarks && (
                    <span>
                      {got} ÷ {total} × 100
                    </span>
                  )}
                </>
              ) : (
                <span className={styles.calcEmpty}>{got && !total ? 'Enter the total marks' : !got && total ? 'Enter the marks obtained' : hasMarks ? 'Check the marks' : 'From the marks'}</span>
              )}
            </div>
          </div>
        )}
        <TextIn {...f('marksObtained')} label="Marks obtained" required mono inputMode="decimal" placeholder={k === 'hslc' ? '540' : '470'} value={got} error={over ?? err(`${at}.marksObtained`)} onChange={(x) => set((d) => void (d.education[k].marksObtained = digits(x)))} />
        <TextIn {...f('totalMarks')} label="Total marks" required mono inputMode="decimal" placeholder={k === 'hslc' ? '600' : '500'} value={total} onChange={(x) => set((d) => void (d.education[k].totalMarks = digits(x)))} />
        <Slot p={p} field={`edu.${k}`} className={span2} label={`${n} marksheet`} action={`Upload ${n} marksheet`} />
      </Grid>
    </Block>
  );
}

export function EducationSection(p: StepProps) {
  return (
    <>
      <HigherLevel p={p} k="pg" />
      <HigherLevel p={p} k="ug" />
      <HigherLevel p={p} k="diploma" />
      <SchoolLevel p={p} k="hslc" />
      <SchoolLevel p={p} k="sslc" />
    </>
  );
}

// ───────────────────────────── 3 · Professional ─────────────────────────────

export function ProfessionalSection(p: StepProps) {
  const { v, set, err, disabled, catalog } = p;
  const pro = v.professional;
  return (
    <>
      <Block
        anchor="professional.internships"
        title="Internships"
        right={listAction(pro.internships.length, disabled, <HeadAdd onClick={() => set((d) => void d.professional.internships.push(empty.internship()))}>Add internship</HeadAdd>)}
        flush
      >
        {pro.internships.map((x, i) => {
          const at = `professional.internships.${i}`;
          const up = (fn: (d: Profile['professional']['internships'][number]) => void) => set((d) => fn(d.professional.internships[i]!));
          const f = (key: string) => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
          return (
            <Entry key={x.uid} no={i + 1} anchor={at} title={x.jobTitle || 'Internship'} sub={x.companyName || undefined} disabled={disabled} onClear={() => set((d) => void (d.professional.internships[i] = cleared(empty.internship, x.uid)))} onRemove={() => set((d) => void d.professional.internships.splice(i, 1))}>
              <Grid cols={3}>
                <TextIn {...f('jobTitle')} label="Job title" required value={x.jobTitle} onChange={(t) => up((d) => void (d.jobTitle = t))} />
                <TextIn {...f('companyName')} label="Company" required value={x.companyName} onChange={(t) => up((d) => void (d.companyName = t))} />
                <TextIn {...f('location')} label="Location" value={x.location} onChange={(t) => up((d) => void (d.location = t))} />
                <TextIn {...f('startDate')} label="Start date" type="date" value={x.startDate} onChange={(t) => up((d) => void (d.startDate = t))} />
                <TextIn {...f('endDate')} label="End date" type="date" value={x.endDate} onChange={(t) => up((d) => void (d.endDate = t))} />
                <Slot p={p} field={`pro.internship.${x.uid}`} label="Certificate" action="Upload certificate" />
                <TextIn {...f('responsibilities')} className={full} label="Responsibilities and achievements" multiline rows={3} maxLength={1500} value={x.responsibilities} onChange={(t) => up((d) => void (d.responsibilities = t))} />
                <TextIn {...f('projectsWorkedOn')} className={full} label="Projects worked on" value={x.projectsWorkedOn} onChange={(t) => up((d) => void (d.projectsWorkedOn = t))} />
              </Grid>
            </Entry>
          );
        })}
      </Block>

      <Block anchor="professional.skills" title="Skills">
        <Grid cols={2}>
          <TagInput path="professional.skills.programmingLanguages" label="Programming languages" disabled={disabled} value={pro.skills.programmingLanguages} onChange={(t) => set((d) => void (d.professional.skills.programmingLanguages = t))} suggestions={['C', 'C++', 'Java', 'Python', 'JavaScript', 'TypeScript', 'Go', 'Kotlin', 'SQL']} />
          <TagInput path="professional.skills.tools" label="Tools and technologies" disabled={disabled} value={pro.skills.tools} onChange={(t) => set((d) => void (d.professional.skills.tools = t))} suggestions={['Git', 'Docker', 'React', 'Node.js', 'Spring Boot', 'MySQL', 'AutoCAD', 'MATLAB']} />
          <TagInput path="professional.skills.otherSkills" label="Other skills" disabled={disabled} value={pro.skills.otherSkills} onChange={(t) => set((d) => void (d.professional.skills.otherSkills = t))} />
          <TagInput path="professional.skills.areasOfInterest" label="Areas of interest" disabled={disabled} value={pro.skills.areasOfInterest} onChange={(t) => set((d) => void (d.professional.skills.areasOfInterest = t))} />
        </Grid>
        <ChipSet path="professional.skills.softSkills" label="Soft skills" options={catalog.softSkills} disabled={disabled} value={pro.skills.softSkills} onChange={(t) => set((d) => void (d.professional.skills.softSkills = t))} />
      </Block>

      <Block
        anchor="professional.academicProjects"
        title="Academic projects"
        right={listAction(pro.academicProjects.length, disabled, <HeadAdd onClick={() => set((d) => void d.professional.academicProjects.push(empty.academicProject()))}>Add project</HeadAdd>)}
        flush
      >
        {pro.academicProjects.map((x, i) => {
          const at = `professional.academicProjects.${i}`;
          const up = (fn: (d: Profile['professional']['academicProjects'][number]) => void) => set((d) => fn(d.professional.academicProjects[i]!));
          const f = (key: string) => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
          return (
            <Entry key={x.uid} no={i + 1} anchor={at} title={x.title || 'Academic project'} sub={x.groupOrSingle ? `${x.groupOrSingle.toLowerCase()} project` : undefined} disabled={disabled} onClear={() => set((d) => void (d.professional.academicProjects[i] = cleared(empty.academicProject, x.uid)))} onRemove={() => set((d) => void d.professional.academicProjects.splice(i, 1))}>
              <Grid cols={3}>
                <TextIn {...f('title')} className={span2} label="Project title" required value={x.title} onChange={(t) => up((d) => void (d.title = t))} />
                <Choice<'Single' | 'Group'> label="Done as" disabled={disabled} value={x.groupOrSingle} onChange={(t) => up((d) => void (d.groupOrSingle = t))} options={[{ value: 'Single', label: 'Single' }, { value: 'Group', label: 'Group' }]} />
                <TextIn {...f('duration')} label="Duration" placeholder="4 months" value={x.duration} onChange={(t) => up((d) => void (d.duration = t))} />
                <TextIn {...f('githubUrl')} className={span2} label="GitHub URL" placeholder="https://github.com/…" value={x.githubUrl} onChange={(t) => up((d) => void (d.githubUrl = t.trim()))} />
                <TextIn {...f('description')} className={full} label="Description" multiline rows={3} maxLength={1500} value={x.description} onChange={(t) => up((d) => void (d.description = t))} />
                <TagInput className={full} label="Technologies" placeholder="Enter a technology and press Enter" disabled={disabled} value={x.technologies} onChange={(t) => up((d) => void (d.technologies = t))} />
              </Grid>
            </Entry>
          );
        })}
      </Block>

      <Block
        anchor="professional.otherProjects"
        title="Other projects"
        right={listAction(pro.otherProjects.length, disabled, <HeadAdd onClick={() => set((d) => void d.professional.otherProjects.push(empty.otherProject()))}>Add project</HeadAdd>)}
        flush
      >
        {pro.otherProjects.map((x, i) => {
          const at = `professional.otherProjects.${i}`;
          const up = (fn: (d: Profile['professional']['otherProjects'][number]) => void) => set((d) => fn(d.professional.otherProjects[i]!));
          const f = (key: string) => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
          return (
            <Entry key={x.uid} no={i + 1} anchor={at} title={x.title || 'Other project'} disabled={disabled} onClear={() => set((d) => void (d.professional.otherProjects[i] = cleared(empty.otherProject, x.uid)))} onRemove={() => set((d) => void d.professional.otherProjects.splice(i, 1))}>
              <Grid cols={3}>
                <TextIn {...f('title')} label="Project title" required value={x.title} onChange={(t) => up((d) => void (d.title = t))} />
                <TextIn {...f('duration')} label="Duration" placeholder="6 weeks" value={x.duration} onChange={(t) => up((d) => void (d.duration = t))} />
                <TextIn {...f('githubUrl')} label="GitHub URL" placeholder="https://github.com/…" value={x.githubUrl} onChange={(t) => up((d) => void (d.githubUrl = t.trim()))} />
                <TextIn {...f('description')} className={full} label="Description" multiline rows={3} maxLength={1500} value={x.description} onChange={(t) => up((d) => void (d.description = t))} />
                <TagInput className={full} label="Technologies" placeholder="Enter a technology and press Enter" disabled={disabled} value={x.technologies} onChange={(t) => up((d) => void (d.technologies = t))} />
              </Grid>
            </Entry>
          );
        })}
      </Block>
    </>
  );
}

// ───────────────────────────── 4 · Certifications & resume ─────────────────────────────

/** Free text with suggestions (another assessment's name). */
function Suggest({ label, value, onChange, suggestions, path, error, disabled, placeholder, required }: { label: string; value: string; onChange: (v: string) => void; suggestions: readonly string[]; path?: string; error?: string; disabled?: boolean; placeholder?: string; required?: boolean }) {
  const list = useRef(`suggest-${Math.random().toString(36).slice(2, 8)}`).current;
  if (disabled) return <ReadValue label={label} value={value} path={path} />;
  return (
    <div data-path={path}>
      <Field label={label} required={required} error={error}>
        {(id, describedBy, invalid) => (
          <>
            <Input id={id} list={list} aria-describedby={describedBy} invalid={invalid} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
            <datalist id={list}>
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </>
        )}
      </Field>
    </div>
  );
}

export function CertificationsSection(p: StepProps) {
  const { v, set, err, disabled, catalog } = p;
  const c = v.certifications;
  type Key = 'offline' | 'online' | 'employability' | 'otherAssessments' | 'achievements';
  const tools = <K extends Key>(key: K, i: number, make: () => Profile['certifications'][K][number]) => {
    const at = `certifications.${key}.${i}`;
    return {
      at,
      f: (k: string) => ({ path: `${at}.${k}`, error: err(`${at}.${k}`), disabled }),
      up: (fn: (d: Profile['certifications'][K][number]) => void) => set((d) => fn(d.certifications[key][i]! as Profile['certifications'][K][number])),
      clear: () => set((d) => void ((d.certifications[key] as Array<{ uid: string }>)[i] = cleared(make, (c[key][i] as { uid: string }).uid))),
      remove: () => set((d) => void d.certifications[key].splice(i, 1)),
    };
  };
  const add = (n: number, label: string, fn: () => void) => listAction(n, disabled, <HeadAdd onClick={fn}>{label}</HeadAdd>);
  return (
    <>
      <Block anchor="certifications.offline" title="Certifications" right={add(c.offline.length, 'Add certification', () => set((d) => void d.certifications.offline.push(empty.offline())))} flush>
        {c.offline.map((x, i) => {
          const t = tools('offline', i, empty.offline);
          return (
            <Entry key={x.uid} no={i + 1} anchor={t.at} title={x.name || 'Certification'} sub={x.organization || undefined} disabled={disabled} onClear={t.clear} onRemove={t.remove}>
              <Grid cols={4}>
                <TextIn {...t.f('name')} className={span2} label="Certification name" required value={x.name} onChange={(s) => t.up((d) => void (d.name = s))} />
                <TextIn {...t.f('organization')} className={span2} label="Issuing organisation" value={x.organization} onChange={(s) => t.up((d) => void (d.organization = s))} />
                <TextIn {...t.f('startDate')} label="Start date" type="date" value={x.startDate} onChange={(s) => t.up((d) => void (d.startDate = s))} />
                <TextIn {...t.f('endDate')} label="End date" type="date" value={x.endDate} onChange={(s) => t.up((d) => void (d.endDate = s))} />
                <Slot p={p} field={`cert.offline.${x.uid}`} className={span2} label="Certificate" action="Upload certificate" />
              </Grid>
            </Entry>
          );
        })}
      </Block>

      <Block anchor="certifications.online" title="Online courses" right={add(c.online.length, 'Add course', () => set((d) => void d.certifications.online.push(empty.online())))} flush>
        {c.online.map((x, i) => {
          const t = tools('online', i, empty.online);
          return (
            <Entry key={x.uid} no={i + 1} anchor={t.at} title={x.courseName || 'Online course'} sub={x.platform || undefined} disabled={disabled} onClear={t.clear} onRemove={t.remove}>
              <Grid cols={4}>
                <TextIn {...t.f('courseName')} className={span2} label="Course name" required value={x.courseName} onChange={(s) => t.up((d) => void (d.courseName = s))} />
                <TextIn {...t.f('platform')} className={span2} label="Platform" placeholder="NPTEL, Coursera, Udemy…" value={x.platform} onChange={(s) => t.up((d) => void (d.platform = s))} />
                <TextIn {...t.f('startDate')} label="Start date" type="date" value={x.startDate} onChange={(s) => t.up((d) => void (d.startDate = s))} />
                <TextIn {...t.f('endDate')} label="End date" type="date" value={x.endDate} onChange={(s) => t.up((d) => void (d.endDate = s))} />
                <Slot p={p} field={`cert.online.${x.uid}`} className={span2} label="Certificate" action="Upload certificate" />
              </Grid>
            </Entry>
          );
        })}
      </Block>

      <Block anchor="certifications.employability" title="Employability assessments" right={add(c.employability.length, 'Add assessment', () => set((d) => void d.certifications.employability.push(empty.employability())))} flush>
        {c.employability.map((x, i) => {
          const t = tools('employability', i, empty.employability);
          return (
            <Entry key={x.uid} no={i + 1} anchor={t.at} title={x.platform || 'Assessment'} sub={x.score ? `score ${x.score}` : undefined} disabled={disabled} onClear={t.clear} onRemove={t.remove}>
              <Grid cols={4}>
                <SelectIn {...t.f('platform')} label="Assessment" options={catalog.assessmentPlatforms} value={x.platform} onChange={(s) => t.up((d) => void (d.platform = s))} />
                <TextIn {...t.f('score')} label="Score" mono inputMode="decimal" value={x.score} onChange={(s) => t.up((d) => void (d.score = s))} />
                <TextIn {...t.f('heldOn')} label="Taken on" type="date" value={x.heldOn} onChange={(s) => t.up((d) => void (d.heldOn = s))} />
                <Slot p={p} field={`cert.employability.${x.uid}`} label="Certificate" action="Upload" />
              </Grid>
            </Entry>
          );
        })}
      </Block>

      <Block
        anchor="certifications.otherAssessments"
        title="Other assessments"
        meta="Tests we can’t read online, like AMCAT or eLitmus — add LeetCode, Codeforces and the others under Coding profiles"
        right={add(c.otherAssessments.length, 'Add assessment', () => set((d) => void d.certifications.otherAssessments.push(empty.otherAssessment())))}
        flush
      >
        {c.otherAssessments.map((x, i) => {
          const t = tools('otherAssessments', i, empty.otherAssessment);
          return (
            <Entry key={x.uid} no={i + 1} anchor={t.at} title={x.name || 'Assessment'} sub={x.score ? `score ${x.score}` : undefined} disabled={disabled} onClear={t.clear} onRemove={t.remove}>
              <Grid cols={4}>
                <Suggest {...t.f('name')} label="Assessment name" required placeholder="AMCAT" suggestions={catalog.codingPlatforms.filter((n) => !READ_FROM_PROFILE.has(n.toLowerCase()))} value={x.name} onChange={(s) => t.up((d) => void (d.name = s))} />
                <TextIn {...t.f('score')} label="Score" mono inputMode="decimal" value={x.score} onChange={(s) => t.up((d) => void (d.score = s))} />
                <TextIn {...t.f('heldOn')} label="Taken on" type="date" value={x.heldOn} onChange={(s) => t.up((d) => void (d.heldOn = s))} />
                <Slot p={p} field={`cert.other.${x.uid}`} label="Certificate" action="Upload" />
              </Grid>
            </Entry>
          );
        })}
      </Block>

      <Block anchor="certifications.achievements" title="Achievements" right={add(c.achievements.length, 'Add achievement', () => set((d) => void d.certifications.achievements.push(empty.achievement())))} flush>
        {c.achievements.map((x, i) => {
          const t = tools('achievements', i, empty.achievement);
          return (
            <Entry key={x.uid} no={i + 1} anchor={t.at} title={x.name || 'Achievement'} sub={x.type || undefined} disabled={disabled} onClear={t.clear} onRemove={t.remove}>
              <Grid cols={4}>
                <TextIn {...t.f('name')} label="Achievement" required value={x.name} onChange={(s) => t.up((d) => void (d.name = s))} />
                <SelectIn {...t.f('type')} label="Type" options={catalog.achievementTypes} value={x.type} onChange={(s) => t.up((d) => void (d.type = s))} />
                <TextIn {...t.f('heldOn')} label="Date" type="date" value={x.heldOn} onChange={(s) => t.up((d) => void (d.heldOn = s))} />
                <Slot p={p} field={`cert.achievement.${x.uid}`} label="Certificate" action="Upload" />
              </Grid>
            </Entry>
          );
        })}
      </Block>

      <Block anchor="certifications.links" title="Professional links">
        <Grid cols={3}>
          <TextIn path="certifications.links.linkedin" error={err('certifications.links.linkedin')} disabled={disabled} label="LinkedIn" placeholder="https://linkedin.com/in/…" value={c.links.linkedin} onChange={(t) => set((d) => void (d.certifications.links.linkedin = t.trim()))} />
          <TextIn path="certifications.links.github" error={err('certifications.links.github')} disabled={disabled} label="GitHub" placeholder="https://github.com/…" value={c.links.github} onChange={(t) => set((d) => void (d.certifications.links.github = t.trim()))} />
          <TextIn path="certifications.links.portfolio" error={err('certifications.links.portfolio')} disabled={disabled} label="Website or portfolio" placeholder="https://…" value={c.links.portfolio} onChange={(t) => set((d) => void (d.certifications.links.portfolio = t.trim()))} />
        </Grid>
      </Block>

      <Block anchor="certifications.coding" title="Coding profiles" meta="LeetCode · Codeforces · CodeChef · HackerRank · Codewars · GeeksforGeeks">
        <CodingUsernames v={v} set={set} err={err} disabled={disabled} />
      </Block>

      <Block anchor="resume" title="Resume">
        <Slot p={p} field="resume" path="resume.file" size="lg" action="Upload your resume" resume />
      </Block>
    </>
  );
}
