'use client';

/**
 * Read-only view of all four steps — the student's “Review and submit” and the staff review page.
 * Documents render next to the field they belong to; `renderDoc` lets staff add Approve / Reject.
 */
import type { ReactNode } from 'react';
import { cx, fmt } from '@/lib/format';
import { LEVEL_LABEL, semesterStatus, type Derived, type Doc, type Identity, type Profile } from '@/lib/placementHub';
import { CODING_META, CODING_PLATFORMS } from '@/lib/coding';
import { DocBadge, Row } from './fields';

type Props = {
  profile: Profile;
  identity: Identity;
  derived: Derived;
  docs: Doc[];
  onEdit?: (step: number) => void;
  /** How to show one document (defaults to a link + review status). */
  renderDoc?: (d: Doc) => ReactNode;
  onView: (d: Doc) => void;
};

const day = (v: string) => (v ? fmt.date(v) : '');
const range = (a: string, b: string) => (a || b ? `${day(a) || '…'} – ${day(b) || 'present'}` : '');
const tags = (t: string[]) => (t.length ? t.join(', ') : '');

function Card({ n, title, onEdit, children }: { n: number; title: string; onEdit?: (step: number) => void; children: ReactNode }) {
  return (
    <section className="rounded-12 border border-card bg-white">
      <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
        <b className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-ink font-mono text-11 font-medium text-white">{n}</b>
        <h3 className="text-14 font-semibold">{title}</h3>
        <span className="flex-1" />
        {onEdit && (
          <button type="button" onClick={() => onEdit(n)} className="rounded-6 px-2 py-1 text-125 font-medium text-link hover:bg-shell">
            Edit
          </button>
        )}
      </div>
      <div className="flex flex-col gap-3 px-4 py-3">{children}</div>
    </section>
  );
}

function Group({ title, children, muted }: { title: ReactNode; children: ReactNode; muted?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className={cx('pb-1 text-12 font-semibold uppercase tracking-[.04em]', muted ? 'text-ink-5' : 'text-group')}>{title}</span>
      {children}
    </div>
  );
}

export function RegistrationSummary({ profile: p, identity: id, derived: dv, docs, onEdit, renderDoc, onView }: Props) {
  const byField = new Map(docs.map((d) => [d.field, d]));
  const D = (field: string) => {
    const d = byField.get(field);
    if (!d) return <span className="text-ink-5">No file</span>;
    if (renderDoc) return renderDoc(d);
    return (
      <span className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onView(d)} className="text-link hover:underline">
          {d.name}
        </button>
        <DocBadge doc={d} />
        {d.status === 'REJECTED' && d.remarks && <span className="text-12 text-danger">— {d.remarks}</span>}
      </span>
    );
  };
  const e = p.education;
  const pro = p.professional;
  const c = p.certifications;
  return (
    <div className="flex flex-col gap-4">
      <Card n={1} title="Basic details & additional information" onEdit={onEdit}>
        <div className="grid grid-cols-2 gap-x-6 max-[760px]:grid-cols-1">
          <div>
            <Row k="Name" kw={140}>{`${id.name}${id.initial ? ` ${id.initial}` : ''}`}</Row>
            <Row k="Roll number" kw={140}>{id.roll}</Row>
            <Row k="Degree · Dept" kw={140}>{[id.degreeShort || id.degree, id.department || id.departmentCode].filter(Boolean).join(' · ')}</Row>
            <Row k="Section · Batch" kw={140}>{[id.section && `Section ${id.section}`, id.batch].filter(Boolean).join(' · ')}</Row>
            <Row k="Admission year" kw={140}>{id.admissionYear}</Row>
            <Row k="Gender" kw={140}>{id.gender}</Row>
          </div>
          <div>
            <Row k="Email" kw={140}>{id.email}</Row>
            <Row k="Alternate email" kw={140}>{id.alternateEmail}</Row>
            <Row k="Phone" kw={140}>{id.phone}</Row>
            <Row k="Date of birth" kw={140}>{day(p.basic.dob)}</Row>
            <Row k="Aadhaar number" kw={140}>{p.basic.aadhaarNo}</Row>
            <Row k="PAN number" kw={140}>{p.basic.panNo}</Row>
          </div>
        </div>
        <Row k="Address" kw={140}>{p.basic.address}</Row>
        <Row k="Summary" kw={140}>{p.basic.summary}</Row>
        <Row k="Aadhaar card" kw={140}>{D('basic.aadhaar')}</Row>
        <Row k="PAN card" kw={140}>{D('basic.pan')}</Row>
      </Card>

      <Card n={2} title="Education details" onEdit={onEdit}>
        {(['pg', 'ug', 'diploma'] as const).map((k) => {
          const lv = e[k];
          const cg = k === 'pg' ? dv.pgCgpa : k === 'ug' ? dv.ugCgpa : dv.diplomaCgpa;
          return (
            <Group key={k} title={`${LEVEL_LABEL[k]}${lv.applicable ? '' : ' · not applicable'}`} muted={!lv.applicable}>
              {lv.applicable && (
                <>
                  <Row k="College" kw={140}>{lv.collegeName}</Row>
                  <Row k="Degree · Dept" kw={140}>{[lv.degree, lv.department].filter(Boolean).join(' · ')}</Row>
                  <Row k="Graduation year" kw={140}>{lv.graduationYear}</Row>
                  <Row k="CGPA" kw={140}>{cg != null ? <b className="mono">{cg.toFixed(2)}</b> : ''}</Row>
                  {lv.semesters.length > 0 && (
                    <div className="mt-1 overflow-x-auto rounded-8 border border-line">
                      <table className="w-full min-w-[560px] text-13">
                        <thead className="bg-subtle text-left text-12 text-ink-3">
                          <tr>
                            <th className="px-2.5 py-1.5 font-medium">Sem</th>
                            <th className="px-2.5 py-1.5 font-medium">GPA</th>
                            <th className="px-2.5 py-1.5 font-medium">Status</th>
                            <th className="px-2.5 py-1.5 font-medium">Arrears (current / total)</th>
                            <th className="px-2.5 py-1.5 font-medium">Marksheet</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lv.semesters.map((s) => (
                            <tr key={s.uid} className="border-t border-line-soft align-top">
                              <td className="mono px-2.5 py-1.5">{s.semNo || '—'}</td>
                              <td className="mono px-2.5 py-1.5">{s.gpa || '—'}</td>
                              <td className="px-2.5 py-1.5">{semesterStatus(s.gpa, byField.has(`edu.${k}.${s.uid}`))}</td>
                              <td className="mono px-2.5 py-1.5">{s.hasArrear ? `${s.currentArrears || 0} / ${s.totalArrears || 0}` : 'None'}</td>
                              <td className="px-2.5 py-1.5">{D(`edu.${k}.${s.uid}`)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </Group>
          );
        })}
        {(['hslc', 'sslc'] as const).map((k) => {
          const sc = e[k];
          return (
            <Group key={k} title={`${k === 'hslc' ? 'HSSLC (12th)' : 'SSLC (10th)'}${sc.applicable ? '' : ' · not applicable'}`} muted={!sc.applicable}>
              {sc.applicable && (
                <>
                  <Row k="School" kw={140}>{sc.schoolName}</Row>
                  <Row k="Year of passing" kw={140}>{sc.yearOfPassing}</Row>
                  <Row k="Marks" kw={140}>{sc.marksObtained || sc.totalMarks ? `${sc.marksObtained || '—'} / ${sc.totalMarks || '—'}` : ''}</Row>
                  <Row k="Percentage" kw={140}>{sc.percentage ? <b className="mono">{sc.percentage}%</b> : ''}</Row>
                  <Row k="Marksheet" kw={140}>{D(`edu.${k}`)}</Row>
                </>
              )}
            </Group>
          );
        })}
        <p className="text-12 text-ink-3">Arrears overall: {dv.arrears.known ? `${dv.arrears.current} current · ${dv.arrears.history} cleared` : 'not provided'}</p>
      </Card>

      <Card n={3} title="Professional & projects" onEdit={onEdit}>
        <Group title={`Internships · ${pro.internships.length}`}>
          {pro.internships.length ? (
            pro.internships.map((x) => (
              <div key={x.uid} className="border-b border-line-soft py-2 text-135 last:border-b-0">
                <b className="font-semibold">{x.jobTitle || 'Untitled'}</b> · {x.companyName}
                {x.location && ` · ${x.location}`}
                <span className="block text-12 text-ink-3">{range(x.startDate, x.endDate)}</span>
                {x.responsibilities && <p className="pt-1 text-13">{x.responsibilities}</p>}
                {x.projectsWorkedOn && <p className="text-12 text-ink-3">Projects: {x.projectsWorkedOn}</p>}
                <div className="pt-1 text-13">{D(`pro.internship.${x.uid}`)}</div>
              </div>
            ))
          ) : (
            <span className="text-13 text-ink-5">None added</span>
          )}
        </Group>
        <Group title="Skillset">
          <Row k="Programming languages" kw={170}>{tags(pro.skills.programmingLanguages)}</Row>
          <Row k="Other skills" kw={170}>{tags(pro.skills.otherSkills)}</Row>
          <Row k="Tools & technologies" kw={170}>{tags(pro.skills.tools)}</Row>
          <Row k="Areas of interest" kw={170}>{tags(pro.skills.areasOfInterest)}</Row>
          <Row k="Soft skills" kw={170}>{tags(pro.skills.softSkills)}</Row>
        </Group>
        {(['academicProjects', 'otherProjects'] as const).map((k) => (
          <Group key={k} title={`${k === 'academicProjects' ? 'Academic projects' : 'Other projects'} · ${pro[k].length}`}>
            {pro[k].length ? (
              pro[k].map((x) => (
                <div key={x.uid} className="border-b border-line-soft py-2 text-135 last:border-b-0">
                  <b className="font-semibold">{x.title || 'Untitled'}</b>
                  {'groupOrSingle' in x && x.groupOrSingle && ` · ${x.groupOrSingle}`}
                  {x.duration && ` · ${x.duration}`}
                  {x.description && <p className="pt-1 text-13">{x.description}</p>}
                  {x.technologies.length > 0 && <p className="text-12 text-ink-3">{x.technologies.join(' · ')}</p>}
                  {x.githubUrl && (
                    <a href={x.githubUrl} target="_blank" rel="noreferrer" className="text-12 text-link hover:underline">
                      {x.githubUrl}
                    </a>
                  )}
                </div>
              ))
            ) : (
              <span className="text-13 text-ink-5">None added</span>
            )}
          </Group>
        ))}
      </Card>

      <Card n={4} title="Certifications, achievements & links" onEdit={onEdit}>
        <ListGroup title="Offline certifications" items={c.offline.map((x) => ({ key: x.uid, main: x.name, meta: [x.organization, range(x.startDate, x.endDate)], doc: D(`cert.offline.${x.uid}`) }))} />
        <ListGroup title="Online courses" items={c.online.map((x) => ({ key: x.uid, main: x.courseName, meta: [x.platform, range(x.startDate, x.endDate)], doc: D(`cert.online.${x.uid}`) }))} />
        <ListGroup title="Employability assessments" items={c.employability.map((x) => ({ key: x.uid, main: x.platform, meta: [x.score && `Score ${x.score}`, day(x.heldOn)], doc: D(`cert.employability.${x.uid}`) }))} />
        <ListGroup title="Other assessments" items={c.otherAssessments.map((x) => ({ key: x.uid, main: x.name, meta: [x.score && `Score ${x.score}`, day(x.heldOn)], doc: D(`cert.other.${x.uid}`) }))} />
        <ListGroup title="Achievements" items={c.achievements.map((x) => ({ key: x.uid, main: x.name, meta: [x.type, day(x.heldOn)], doc: D(`cert.achievement.${x.uid}`) }))} />
        <Group title="Professional links">
          <Row k="LinkedIn" kw={140}>{c.links.linkedin}</Row>
          <Row k="GitHub" kw={140}>{c.links.github}</Row>
          <Row k="Portfolio" kw={140}>{c.links.portfolio}</Row>
        </Group>
        <Group title="Coding profiles">
          {CODING_PLATFORMS.map((k) => (
            <Row key={k} k={CODING_META[k].name} kw={140}>
              {c.coding?.[k] ? <span className="font-mono text-13">{c.coding[k]}</span> : ''}
            </Row>
          ))}
        </Group>
        <Group title="Resume">
          <div className="text-135">{D('resume')}</div>
        </Group>
      </Card>
    </div>
  );
}

function ListGroup({ title, items }: { title: string; items: Array<{ key: string; main: string; meta: Array<string | false | undefined>; doc: ReactNode }> }) {
  return (
    <Group title={`${title} · ${items.length}`}>
      {items.length ? (
        items.map((x) => (
          <div key={x.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line-soft py-2 text-135 last:border-b-0">
            <b className="font-semibold">{x.main || 'Untitled'}</b>
            <span className="text-12 text-ink-3">{x.meta.filter(Boolean).join(' · ')}</span>
            <span className="ml-auto text-13">{x.doc}</span>
          </div>
        ))
      ) : (
        <span className="text-13 text-ink-5">None added</span>
      )}
    </Group>
  );
}
