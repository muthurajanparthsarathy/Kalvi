/**
 * The registration's four sections — the same fields, labels and rules as Kalvi on the web
 * (Client/src/components/placement/hub/steps.tsx), laid out for a phone: one group card per topic, fields stacked,
 * dates and marks in pairs, repeatable records as numbered entries with "+ Add" underneath.
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AddRow, ChipSet, Choice, DateField, Entry, Group, Pair, ReadValue, SelectField, TagField, TextField, Toggle } from '@/components/form';
import { Pill, T } from '@/components/ui';
import { empty, LEVEL_LABEL, LEVEL_TITLE, levelCgpa, schoolPercentage, SEMESTER_TONE, semesterStatus, type Catalog, type Doc, type Identity, type Level, type Profile, type Semester } from '@/lib/register';
import { C, F } from '@/theme/tokens';

export type SectionProps = {
  v: Profile;
  set: (fn: (p: Profile) => void) => void;
  err: (path: string) => string | undefined;
  disabled: boolean;
  identity: Identity;
  catalog: Catalog;
  doc: (field: string) => Doc | undefined;
  /** A document slot for `field` (upload / view / replace / remove). */
  slot: (field: string, label: string, opts?: { resume?: boolean; path?: string; big?: boolean }) => ReactNode;
  /** The alternate email card (its own save). */
  altEmail: ReactNode;
};

const digits = (x: string) => x.replace(/[^\d.]/g, '');
const whole = (x: string, n = 2) => x.replace(/\D/g, '').slice(0, n);
const noneAdded = (disabled: boolean, n: number) => (disabled && !n ? <T style={{ fontSize: 12.5, color: C.ink4, fontFamily: F.regular }}>None added</T> : null);

// ───────────────────────────── 1 · Basic details ─────────────────────────────

export function BasicSection({ v, set, err, disabled, identity: id, slot, altEmail }: SectionProps) {
  const at = (path: string) => ({ path, error: err(path), disabled });
  return (
    <>
      <Group title="College record" sub="From your college account — ask your HOD to correct anything wrong" path="identity">
        <ReadValue label="Name" value={`${id.name}${id.initial ? ` ${id.initial}` : ''}`} />
        <Pair>
          <ReadValue label="Roll number" value={id.roll} mono />
          <ReadValue label="Gender" value={id.gender} />
        </Pair>
        <ReadValue label="Degree · Department" value={[id.degreeShort || id.degree, id.departmentCode || id.department].filter(Boolean).join(' · ')} />
        <ReadValue label="Section · Batch" value={[id.section && `Section ${id.section}`, id.batch].filter(Boolean).join(' · ')} />
        <ReadValue label="College email" value={id.email} />
        <ReadValue label="Phone" value={id.phone} mono />
        {altEmail}
      </Group>

      <Group title="Personal details" path="basic.personal">
        <DateField {...at('basic.dob')} label="Date of birth" value={v.basic.dob} initialYear={new Date().getFullYear() - 20} onChange={(x) => set((d) => void (d.basic.dob = x))} />
        <TextField {...at('basic.address')} label="Address" multiline rows={2} maxLength={500} placeholder="Door number, street, city, PIN code" value={v.basic.address} onChange={(x) => set((d) => void (d.basic.address = x))} />
        <TextField {...at('basic.summary')} label="Profile summary" multiline rows={4} maxLength={1500} placeholder="A few lines about you — your strengths and the kind of role you’re looking for." value={v.basic.summary} onChange={(x) => set((d) => void (d.basic.summary = x))} />
      </Group>

      <Group title="Identity documents" path="basic.ids">
        <TextField {...at('basic.aadhaarNo')} label="Aadhaar number" mono keyboardType="number-pad" placeholder="12 digits" maxLength={14} value={v.basic.aadhaarNo} onChange={(x) => set((d) => void (d.basic.aadhaarNo = x.replace(/[^\d ]/g, '')))} />
        {slot('basic.aadhaar', 'Aadhaar card')}
        <TextField {...at('basic.panNo')} label="PAN number" mono autoCapitalize="characters" placeholder="ABCDE1234F" maxLength={10} value={v.basic.panNo} onChange={(x) => set((d) => void (d.basic.panNo = x.toUpperCase()))} />
        {slot('basic.pan', 'PAN card')}
      </Group>
    </>
  );
}

// ───────────────────────────── 2 · Education ─────────────────────────────

function Applicable({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled: boolean }) {
  if (disabled) return on ? null : <T style={{ fontSize: 12, color: C.ink4, fontFamily: F.medium }}>Not applicable</T>;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <T style={{ fontSize: 12, color: on ? C.accentInk : C.ink4, fontFamily: F.medium }}>{on ? 'Applicable' : 'Not applicable'}</T>
      <Toggle label={`${label} applicable`} value={on} onChange={onChange} />
    </View>
  );
}

function Semesters({ p, k }: { p: SectionProps; k: Level }) {
  const { v, set, err, disabled, catalog, doc, slot } = p;
  const lv = v.education[k];
  const L = LEVEL_LABEL[k];
  const at = `education.${k}`;
  const { cgpa, counted } = levelCgpa(lv.semesters, catalog.gpaScale);
  const gpaOk = (g: string) => g.trim() !== '' && !Number.isNaN(Number(g)) && Number(g) >= 0 && Number(g) <= catalog.gpaScale;
  // The next semester can be added only once every semester so far has a valid GPA (as on the web).
  const waiting = lv.semesters.findIndex((s) => !gpaOk(s.gpa));
  const nextSem = () => String(Math.max(0, ...lv.semesters.map((s) => Number(s.semNo) || 0)) + 1);
  const up = (i: number, fn: (s: Semester) => void) => set((d) => fn(d.education[k].semesters[i]!));
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T style={{ fontFamily: F.semibold, fontSize: 13.5, color: C.ink }}>Semesters</T>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
          <T style={{ fontSize: 12, color: C.ink4, fontFamily: F.medium }}>{L} CGPA</T>
          <T style={{ fontSize: 16, color: C.ink, fontFamily: F.bold }}>{cgpa != null ? cgpa.toFixed(2) : '—'}</T>
          <T style={{ fontSize: 12, color: C.ink4, fontFamily: F.regular }}>/ {catalog.gpaScale}{cgpa != null && counted < lv.semesters.length ? ` · ${counted} of ${lv.semesters.length}` : ''}</T>
        </View>
      </View>
      {lv.semesters.map((s, i) => {
        const sp = `${at}.semesters.${i}`;
        const n = s.semNo || String(i + 1);
        const gpaErr = (s.gpa && !gpaOk(s.gpa) ? `GPA is between 0 and ${catalog.gpaScale}` : undefined) ?? err(`${sp}.gpa`);
        const status = semesterStatus(s.gpa, !!doc(`edu.${k}.${s.uid}`));
        return (
          <Entry key={s.uid} no={i + 1} title={`Semester ${n}`} disabled={disabled} path={sp} onRemove={() => set((d) => void d.education[k].semesters.splice(i, 1))}>
            <Pill tone={SEMESTER_TONE[status] ?? 'neutral'} label={status} style={{ marginTop: -6 }} />
            <Pair>
              <TextField path={`${sp}.semNo`} error={err(`${sp}.semNo`)} disabled={disabled} label="Semester" mono keyboardType="number-pad" value={s.semNo} onChange={(x) => up(i, (d) => void (d.semNo = whole(x)))} />
              <TextField path={`${sp}.gpa`} error={gpaErr} disabled={disabled} required label="GPA" mono keyboardType="decimal-pad" placeholder={`0 – ${catalog.gpaScale}`} value={s.gpa} onChange={(x) => up(i, (d) => void (d.gpa = digits(x).slice(0, 5)))} />
            </Pair>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <T style={{ fontFamily: F.medium, fontSize: 13, color: C.ink2 }}>Any arrears in this semester?</T>
              {disabled ? <T v="strong">{s.hasArrear ? 'Yes' : 'No'}</T> : <Toggle label={`${L} semester ${n}: has arrears`} value={s.hasArrear} onChange={(on) => up(i, (d) => void (d.hasArrear = on))} />}
            </View>
            {s.hasArrear && (
              <Pair>
                <TextField path={`${sp}.currentArrears`} error={err(`${sp}.currentArrears`)} disabled={disabled} label="Current arrears" mono keyboardType="number-pad" placeholder="0" value={s.currentArrears} onChange={(x) => up(i, (d) => void (d.currentArrears = whole(x)))} />
                <TextField path={`${sp}.totalArrears`} error={err(`${sp}.totalArrears`)} disabled={disabled} label="Total arrears" mono keyboardType="number-pad" placeholder="0" value={s.totalArrears} onChange={(x) => up(i, (d) => void (d.totalArrears = whole(x)))} />
              </Pair>
            )}
            {slot(`edu.${k}.${s.uid}`, `Semester ${n} marksheet`)}
          </Entry>
        );
      })}
      {!disabled &&
        (waiting >= 0 ? (
          <T style={{ fontSize: 12.5, color: C.ink4, fontFamily: F.regular }}>Enter a valid GPA for semester {lv.semesters[waiting]!.semNo || waiting + 1} to add the next one.</T>
        ) : (
          lv.semesters.length < 16 && <AddRow label="Add semester" onPress={() => set((d) => void d.education[k].semesters.push(empty.semester(nextSem())))} />
        ))}
      {disabled && !lv.semesters.length && noneAdded(true, 0)}
    </View>
  );
}

function HigherLevel({ p, k }: { p: SectionProps; k: Level }) {
  const { v, set, err, disabled } = p;
  const lv = v.education[k];
  const at = `education.${k}`;
  const f = (key: 'collegeName' | 'degree' | 'department' | 'graduationYear') => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled, value: lv[key] });
  return (
    <Group title={LEVEL_TITLE[k]} path={at} off={!lv.applicable} right={<Applicable label={LEVEL_LABEL[k]} on={lv.applicable} disabled={disabled} onChange={(on) => set((d) => void (d.education[k].applicable = on))} />}>
      <TextField {...f('collegeName')} label="College name" onChange={(x) => set((d) => void (d.education[k].collegeName = x))} />
      <Pair>
        <TextField {...f('degree')} label="Degree" placeholder={k === 'diploma' ? 'Diploma' : k === 'pg' ? 'M.E.' : 'B.E.'} onChange={(x) => set((d) => void (d.education[k].degree = x))} />
        <TextField {...f('graduationYear')} label="Graduation year" mono keyboardType="number-pad" placeholder="2027" onChange={(x) => set((d) => void (d.education[k].graduationYear = whole(x, 4)))} />
      </Pair>
      <TextField {...f('department')} label="Department" onChange={(x) => set((d) => void (d.education[k].department = x))} />
      <Semesters p={p} k={k} />
    </Group>
  );
}

function SchoolLevel({ p, k }: { p: SectionProps; k: 'hslc' | 'sslc' }) {
  const { v, set, err, disabled, slot } = p;
  const sc = v.education[k];
  const at = `education.${k}`;
  const n = k === 'hslc' ? '12th' : '10th';
  const f = (key: 'schoolName' | 'yearOfPassing') => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
  const got = sc.marksObtained;
  const total = sc.totalMarks;
  const over = got && total && Number(got) > Number(total) ? 'Marks obtained can’t be more than the total' : undefined;
  const pct = schoolPercentage(sc) || (!got && !total ? sc.percentage : '');
  return (
    <Group title={k === 'hslc' ? 'HSSLC — 12th' : 'SSLC — 10th'} path={at} off={!sc.applicable} right={<Applicable label={k === 'hslc' ? 'HSSLC (12th)' : 'SSLC (10th)'} on={sc.applicable} disabled={disabled} onChange={(on) => set((d) => void (d.education[k].applicable = on))} />}>
      <TextField {...f('schoolName')} label="School name" required value={sc.schoolName} onChange={(x) => set((d) => void (d.education[k].schoolName = x))} />
      <Pair>
        <TextField {...f('yearOfPassing')} label="Year of passing" required mono keyboardType="number-pad" placeholder={k === 'hslc' ? '2023' : '2021'} value={sc.yearOfPassing} onChange={(x) => set((d) => void (d.education[k].yearOfPassing = whole(x, 4)))} />
        <ReadValue label="Percentage" value={pct ? `${pct}%` : ''} />
      </Pair>
      <Pair>
        <TextField path={`${at}.marksObtained`} disabled={disabled} label="Marks obtained" required mono keyboardType="decimal-pad" placeholder={k === 'hslc' ? '540' : '470'} value={got} error={over ?? err(`${at}.marksObtained`)} onChange={(x) => set((d) => void (d.education[k].marksObtained = digits(x).slice(0, 6)))} />
        <TextField path={`${at}.totalMarks`} disabled={disabled} label="Total marks" required mono keyboardType="decimal-pad" placeholder={k === 'hslc' ? '600' : '500'} value={total} error={err(`${at}.totalMarks`)} onChange={(x) => set((d) => void (d.education[k].totalMarks = digits(x).slice(0, 6)))} />
      </Pair>
      {slot(`edu.${k}`, `${n} marksheet`)}
    </Group>
  );
}

export function EducationSection(p: SectionProps) {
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

export function ProfessionalSection({ v, set, err, disabled, catalog, slot }: SectionProps) {
  const pro = v.professional;
  return (
    <>
      <Group title="Internships" path="professional.internships" right={noneAdded(disabled, pro.internships.length)}>
        {pro.internships.map((x, i) => {
          const at = `professional.internships.${i}`;
          const f = (key: keyof typeof x) => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
          const up = (fn: (d: typeof x) => void) => set((d) => fn(d.professional.internships[i]!));
          return (
            <Entry key={x.uid} no={i + 1} path={at} title={x.jobTitle || 'Internship'} sub={x.companyName || undefined} disabled={disabled} onRemove={() => set((d) => void d.professional.internships.splice(i, 1))}>
              <TextField {...f('jobTitle')} label="Job title" required value={x.jobTitle} onChange={(t) => up((d) => void (d.jobTitle = t))} />
              <TextField {...f('companyName')} label="Company" required value={x.companyName} onChange={(t) => up((d) => void (d.companyName = t))} />
              <TextField {...f('location')} label="Location" value={x.location} onChange={(t) => up((d) => void (d.location = t))} />
              <Pair>
                <DateField {...f('startDate')} label="Start date" value={x.startDate} onChange={(t) => up((d) => void (d.startDate = t))} />
                <DateField {...f('endDate')} label="End date" value={x.endDate} onChange={(t) => up((d) => void (d.endDate = t))} />
              </Pair>
              <TextField {...f('responsibilities')} label="Responsibilities and achievements" multiline rows={3} maxLength={1500} value={x.responsibilities} onChange={(t) => up((d) => void (d.responsibilities = t))} />
              <TextField {...f('projectsWorkedOn')} label="Projects worked on" value={x.projectsWorkedOn} onChange={(t) => up((d) => void (d.projectsWorkedOn = t))} />
              {slot(`pro.internship.${x.uid}`, 'Internship certificate')}
            </Entry>
          );
        })}
        {!disabled && pro.internships.length < 20 && <AddRow label="Add internship" onPress={() => set((d) => void d.professional.internships.push(empty.internship()))} />}
      </Group>

      <Group title="Skills" path="professional.skills">
        <TagField path="professional.skills.programmingLanguages" label="Programming languages" disabled={disabled} value={pro.skills.programmingLanguages} onChange={(t) => set((d) => void (d.professional.skills.programmingLanguages = t))} suggestions={['C', 'C++', 'Java', 'Python', 'JavaScript', 'TypeScript', 'Go', 'Kotlin', 'SQL']} />
        <TagField path="professional.skills.tools" label="Tools and technologies" disabled={disabled} value={pro.skills.tools} onChange={(t) => set((d) => void (d.professional.skills.tools = t))} suggestions={['Git', 'Docker', 'React', 'Node.js', 'Spring Boot', 'MySQL', 'AutoCAD', 'MATLAB']} />
        <TagField path="professional.skills.otherSkills" label="Other skills" disabled={disabled} value={pro.skills.otherSkills} onChange={(t) => set((d) => void (d.professional.skills.otherSkills = t))} />
        <TagField path="professional.skills.areasOfInterest" label="Areas of interest" disabled={disabled} value={pro.skills.areasOfInterest} onChange={(t) => set((d) => void (d.professional.skills.areasOfInterest = t))} />
        <ChipSet path="professional.skills.softSkills" label="Soft skills" options={catalog.softSkills} disabled={disabled} value={pro.skills.softSkills} onChange={(t) => set((d) => void (d.professional.skills.softSkills = t))} />
      </Group>

      <Group title="Academic projects" path="professional.academicProjects" right={noneAdded(disabled, pro.academicProjects.length)}>
        {pro.academicProjects.map((x, i) => {
          const at = `professional.academicProjects.${i}`;
          const f = (key: keyof typeof x) => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
          const up = (fn: (d: typeof x) => void) => set((d) => fn(d.professional.academicProjects[i]!));
          return (
            <Entry key={x.uid} no={i + 1} path={at} title={x.title || 'Academic project'} sub={x.groupOrSingle ? `${x.groupOrSingle.toLowerCase()} project` : undefined} disabled={disabled} onRemove={() => set((d) => void d.professional.academicProjects.splice(i, 1))}>
              <TextField {...f('title')} label="Project title" required value={x.title} onChange={(t) => up((d) => void (d.title = t))} />
              <Choice<'Single' | 'Group'> path={`${at}.groupOrSingle`} label="Done as" disabled={disabled} value={x.groupOrSingle} onChange={(t) => up((d) => void (d.groupOrSingle = t))} options={[{ value: 'Single', label: 'Single' }, { value: 'Group', label: 'Group' }]} />
              <TextField {...f('duration')} label="Duration" placeholder="4 months" value={x.duration} onChange={(t) => up((d) => void (d.duration = t))} />
              <TextField {...f('githubUrl')} label="GitHub URL" keyboardType="url" placeholder="https://github.com/…" value={x.githubUrl} onChange={(t) => up((d) => void (d.githubUrl = t.trim()))} />
              <TextField {...f('description')} label="Description" multiline rows={3} maxLength={1500} value={x.description} onChange={(t) => up((d) => void (d.description = t))} />
              <TagField path={`${at}.technologies`} label="Technologies" placeholder="Type a technology" disabled={disabled} value={x.technologies} onChange={(t) => up((d) => void (d.technologies = t))} />
            </Entry>
          );
        })}
        {!disabled && pro.academicProjects.length < 20 && <AddRow label="Add academic project" onPress={() => set((d) => void d.professional.academicProjects.push(empty.academicProject()))} />}
      </Group>

      <Group title="Other projects" path="professional.otherProjects" right={noneAdded(disabled, pro.otherProjects.length)}>
        {pro.otherProjects.map((x, i) => {
          const at = `professional.otherProjects.${i}`;
          const f = (key: keyof typeof x) => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
          const up = (fn: (d: typeof x) => void) => set((d) => fn(d.professional.otherProjects[i]!));
          return (
            <Entry key={x.uid} no={i + 1} path={at} title={x.title || 'Other project'} disabled={disabled} onRemove={() => set((d) => void d.professional.otherProjects.splice(i, 1))}>
              <TextField {...f('title')} label="Project title" required value={x.title} onChange={(t) => up((d) => void (d.title = t))} />
              <TextField {...f('duration')} label="Duration" placeholder="6 weeks" value={x.duration} onChange={(t) => up((d) => void (d.duration = t))} />
              <TextField {...f('githubUrl')} label="GitHub URL" keyboardType="url" placeholder="https://github.com/…" value={x.githubUrl} onChange={(t) => up((d) => void (d.githubUrl = t.trim()))} />
              <TextField {...f('description')} label="Description" multiline rows={3} maxLength={1500} value={x.description} onChange={(t) => up((d) => void (d.description = t))} />
              <TagField path={`${at}.technologies`} label="Technologies" placeholder="Type a technology" disabled={disabled} value={x.technologies} onChange={(t) => up((d) => void (d.technologies = t))} />
            </Entry>
          );
        })}
        {!disabled && pro.otherProjects.length < 20 && <AddRow label="Add other project" onPress={() => set((d) => void d.professional.otherProjects.push(empty.otherProject()))} />}
      </Group>
    </>
  );
}

// ───────────────────────────── 4 · Certifications & resume ─────────────────────────────

export function CertificationsSection({ v, set, err, disabled, catalog, slot }: SectionProps) {
  const c = v.certifications;
  const field = (at: string) => (key: string) => ({ path: `${at}.${key}`, error: err(`${at}.${key}`), disabled });
  return (
    <>
      <Group title="Certifications" path="certifications.offline" right={noneAdded(disabled, c.offline.length)}>
        {c.offline.map((x, i) => {
          const at = `certifications.offline.${i}`;
          const f = field(at);
          const up = (fn: (d: typeof x) => void) => set((d) => fn(d.certifications.offline[i]!));
          return (
            <Entry key={x.uid} no={i + 1} path={at} title={x.name || 'Certification'} sub={x.organization || undefined} disabled={disabled} onRemove={() => set((d) => void d.certifications.offline.splice(i, 1))}>
              <TextField {...f('name')} label="Certification name" required value={x.name} onChange={(s) => up((d) => void (d.name = s))} />
              <TextField {...f('organization')} label="Issuing organisation" value={x.organization} onChange={(s) => up((d) => void (d.organization = s))} />
              <Pair>
                <DateField {...f('startDate')} label="Start date" value={x.startDate} onChange={(s) => up((d) => void (d.startDate = s))} />
                <DateField {...f('endDate')} label="End date" value={x.endDate} onChange={(s) => up((d) => void (d.endDate = s))} />
              </Pair>
              {slot(`cert.offline.${x.uid}`, 'Certificate')}
            </Entry>
          );
        })}
        {!disabled && c.offline.length < 30 && <AddRow label="Add certification" onPress={() => set((d) => void d.certifications.offline.push(empty.offline()))} />}
      </Group>

      <Group title="Online courses" path="certifications.online" right={noneAdded(disabled, c.online.length)}>
        {c.online.map((x, i) => {
          const at = `certifications.online.${i}`;
          const f = field(at);
          const up = (fn: (d: typeof x) => void) => set((d) => fn(d.certifications.online[i]!));
          return (
            <Entry key={x.uid} no={i + 1} path={at} title={x.courseName || 'Online course'} sub={x.platform || undefined} disabled={disabled} onRemove={() => set((d) => void d.certifications.online.splice(i, 1))}>
              <TextField {...f('courseName')} label="Course name" required value={x.courseName} onChange={(s) => up((d) => void (d.courseName = s))} />
              <TextField {...f('platform')} label="Platform" placeholder="NPTEL, Coursera, Udemy…" value={x.platform} onChange={(s) => up((d) => void (d.platform = s))} />
              <Pair>
                <DateField {...f('startDate')} label="Start date" value={x.startDate} onChange={(s) => up((d) => void (d.startDate = s))} />
                <DateField {...f('endDate')} label="End date" value={x.endDate} onChange={(s) => up((d) => void (d.endDate = s))} />
              </Pair>
              {slot(`cert.online.${x.uid}`, 'Certificate')}
            </Entry>
          );
        })}
        {!disabled && c.online.length < 30 && <AddRow label="Add course" onPress={() => set((d) => void d.certifications.online.push(empty.online()))} />}
      </Group>

      <Group title="Employability assessments" path="certifications.employability" right={noneAdded(disabled, c.employability.length)}>
        {c.employability.map((x, i) => {
          const at = `certifications.employability.${i}`;
          const f = field(at);
          const up = (fn: (d: typeof x) => void) => set((d) => fn(d.certifications.employability[i]!));
          return (
            <Entry key={x.uid} no={i + 1} path={at} title={x.platform || 'Assessment'} sub={x.score ? `score ${x.score}` : undefined} disabled={disabled} onRemove={() => set((d) => void d.certifications.employability.splice(i, 1))}>
              <SelectField {...f('platform')} label="Assessment" options={catalog.assessmentPlatforms} value={x.platform} onChange={(s) => up((d) => void (d.platform = s))} />
              <Pair>
                <TextField {...f('score')} label="Score" mono keyboardType="decimal-pad" value={x.score} onChange={(s) => up((d) => void (d.score = s))} />
                <DateField {...f('heldOn')} label="Taken on" value={x.heldOn} onChange={(s) => up((d) => void (d.heldOn = s))} />
              </Pair>
              {slot(`cert.employability.${x.uid}`, 'Certificate')}
            </Entry>
          );
        })}
        {!disabled && c.employability.length < 30 && <AddRow label="Add assessment" onPress={() => set((d) => void d.certifications.employability.push(empty.employability()))} />}
      </Group>

      <Group title="Other assessments" path="certifications.otherAssessments" right={noneAdded(disabled, c.otherAssessments.length)}>
        {c.otherAssessments.map((x, i) => {
          const at = `certifications.otherAssessments.${i}`;
          const f = field(at);
          const up = (fn: (d: typeof x) => void) => set((d) => fn(d.certifications.otherAssessments[i]!));
          return (
            <Entry key={x.uid} no={i + 1} path={at} title={x.name || 'Assessment'} sub={x.score ? `score ${x.score}` : undefined} disabled={disabled} onRemove={() => set((d) => void d.certifications.otherAssessments.splice(i, 1))}>
              <TextField {...f('name')} label="Assessment name" required placeholder="HackerRank" value={x.name} onChange={(s) => up((d) => void (d.name = s))} />
              {!disabled && !x.name && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: -6 }}>
                  {catalog.codingPlatforms.map((s) => (
                    <T key={s} onPress={() => up((d) => void (d.name = s))} style={{ fontSize: 12.5, fontFamily: F.medium, color: C.accentInk, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: C.accentWash, overflow: 'hidden' }}>{s}</T>
                  ))}
                </View>
              )}
              <Pair>
                <TextField {...f('score')} label="Score" mono keyboardType="decimal-pad" value={x.score} onChange={(s) => up((d) => void (d.score = s))} />
                <DateField {...f('heldOn')} label="Taken on" value={x.heldOn} onChange={(s) => up((d) => void (d.heldOn = s))} />
              </Pair>
              {slot(`cert.other.${x.uid}`, 'Certificate')}
            </Entry>
          );
        })}
        {!disabled && c.otherAssessments.length < 30 && <AddRow label="Add assessment" onPress={() => set((d) => void d.certifications.otherAssessments.push(empty.otherAssessment()))} />}
      </Group>

      <Group title="Achievements" path="certifications.achievements" right={noneAdded(disabled, c.achievements.length)}>
        {c.achievements.map((x, i) => {
          const at = `certifications.achievements.${i}`;
          const f = field(at);
          const up = (fn: (d: typeof x) => void) => set((d) => fn(d.certifications.achievements[i]!));
          return (
            <Entry key={x.uid} no={i + 1} path={at} title={x.name || 'Achievement'} sub={x.type || undefined} disabled={disabled} onRemove={() => set((d) => void d.certifications.achievements.splice(i, 1))}>
              <TextField {...f('name')} label="Achievement" required value={x.name} onChange={(s) => up((d) => void (d.name = s))} />
              <Pair>
                <SelectField {...f('type')} label="Type" options={catalog.achievementTypes} value={x.type} onChange={(s) => up((d) => void (d.type = s))} />
                <DateField {...f('heldOn')} label="Date" value={x.heldOn} onChange={(s) => up((d) => void (d.heldOn = s))} />
              </Pair>
              {slot(`cert.achievement.${x.uid}`, 'Certificate')}
            </Entry>
          );
        })}
        {!disabled && c.achievements.length < 30 && <AddRow label="Add achievement" onPress={() => set((d) => void d.certifications.achievements.push(empty.achievement()))} />}
      </Group>

      <Group title="Professional links" path="certifications.links">
        <TextField path="certifications.links.linkedin" error={err('certifications.links.linkedin')} disabled={disabled} label="LinkedIn" keyboardType="url" placeholder="https://linkedin.com/in/…" value={c.links.linkedin} onChange={(t) => set((d) => void (d.certifications.links.linkedin = t.trim()))} />
        <TextField path="certifications.links.github" error={err('certifications.links.github')} disabled={disabled} label="GitHub" keyboardType="url" placeholder="https://github.com/…" value={c.links.github} onChange={(t) => set((d) => void (d.certifications.links.github = t.trim()))} />
        <TextField path="certifications.links.portfolio" error={err('certifications.links.portfolio')} disabled={disabled} label="Website or portfolio" keyboardType="url" placeholder="https://…" value={c.links.portfolio} onChange={(t) => set((d) => void (d.certifications.links.portfolio = t.trim()))} />
      </Group>

      <Group title="Resume" path="resume">
        {slot('resume', 'Resume', { resume: true, path: 'resume.file', big: true })}
      </Group>
    </>
  );
}
