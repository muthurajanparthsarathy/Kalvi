/**
 * Resumes from the placement registration: the student's details, education, skills, internships, projects,
 * certifications and achievements laid out in one of a few templates and drawn as a real PDF (selectable text) with
 * jsPDF. The same PDF is shown as the preview and downloaded, so what the student sees is what they get.
 * Aadhaar, PAN and date of birth stay out — a resume is shared with companies.
 */
import { jsPDF } from 'jspdf';
import { levelCgpa, schoolPercentage, type Identity, type Profile } from './placementHub';

export type ResumeTemplate = 'classic' | 'modern' | 'compact';
export const RESUME_TEMPLATES: Array<{ key: ResumeTemplate; name: string; hint: string }> = [
  { key: 'classic', name: 'Classic', hint: 'One column with clean headings — suits every company' },
  { key: 'modern', name: 'Modern', hint: 'A coloured side panel for contact, links and skills' },
  { key: 'compact', name: 'Compact', hint: 'A bold header and tight spacing — fits more on a page' },
];

/** One entry: a degree, internship, project, certificate … */
type Item = { title: string; sub?: string; when?: string; right?: string; lines?: string[]; tags?: string };
export type ResumeData = {
  name: string;
  headline: string;
  contact: string[];
  links: string[];
  summary: string;
  education: Item[];
  skills: Array<[string, string[]]>;
  experience: Item[];
  projects: Item[];
  certifications: Item[];
  assessments: Item[];
  achievements: Item[];
};

// The PDF's built-in fonts cover Latin-1 only: curly quotes, dashes and the like become their plain forms.
const clean = (s: string | null | undefined) =>
  (s ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/•/g, '-')
    .replace(/[^\x00-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (d: string) => {
  const m = /^(\d{4})-(\d{2})/.exec(d ?? '');
  return m ? `${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`.trim() : clean(d);
};
const range = (a: string, b: string) => [month(a), month(b)].filter(Boolean).join(' - ');
const lines = (s: string) =>
  clean(s.replace(/\r/g, ''))
    ? s
        .split(/\n+|(?<=\.)\s+(?=[A-Z])/)
        .map(clean)
        .filter(Boolean)
    : [];

/** The registration, as a resume. */
export function toResume(p: Profile, id: Identity, college: string, gpaScale: number): ResumeData {
  const name = clean([id.name, id.initial].filter(Boolean).join(' '));
  const e = p.education;
  const education: Item[] = [];
  for (const k of ['pg', 'ug', 'diploma'] as const) {
    const h = e[k];
    if (!h.applicable || !(h.degree || h.department || h.collegeName)) continue;
    const { cgpa } = levelCgpa(h.semesters, gpaScale);
    education.push({ title: clean([h.degree, h.department].filter(Boolean).join(' - ')) || 'Degree', sub: clean(h.collegeName), when: h.graduationYear ? `${h.graduationYear}` : '', right: cgpa != null ? `CGPA ${cgpa.toFixed(2)} / ${gpaScale}` : '' });
  }
  for (const [k, label] of [['hslc', 'Higher Secondary (12th)'], ['sslc', 'Secondary School (10th)']] as const) {
    const s = e[k];
    if (!s.applicable || !(s.schoolName || s.percentage || s.marksObtained)) continue;
    const pct = schoolPercentage(s) || s.percentage;
    education.push({ title: label, sub: clean(s.schoolName), when: clean(s.yearOfPassing), right: pct ? `${pct}%` : '' });
  }
  const sk = p.professional.skills;
  const skills: Array<[string, string[]]> = (
    [
      ['Programming', sk.programmingLanguages],
      ['Tools', sk.tools],
      ['Skills', sk.otherSkills],
      ['Soft skills', sk.softSkills],
      ['Interests', sk.areasOfInterest],
    ] as Array<[string, string[]]>
  )
    .map(([l, v]) => [l, v.map(clean).filter(Boolean)] as [string, string[]])
    .filter(([, v]) => v.length);
  const c = p.certifications;
  return {
    name: name || 'Your name',
    headline: clean([[id.degreeShort || id.degree, id.department].filter(Boolean).join(' '), college, id.batch && `Batch ${id.batch}`].filter(Boolean).join(' | ')),
    contact: [id.email, id.phone, p.basic.address].map(clean).filter(Boolean),
    links: [c.links.linkedin, c.links.github, c.links.portfolio].map(clean).filter(Boolean),
    summary: clean(p.basic.summary),
    education,
    skills,
    experience: p.professional.internships
      .filter((x) => x.jobTitle || x.companyName)
      .map((x) => ({ title: clean(x.jobTitle) || 'Intern', sub: clean([x.companyName, x.location].filter(Boolean).join(', ')), when: range(x.startDate, x.endDate), lines: [...lines(x.responsibilities), ...(x.projectsWorkedOn ? [`Projects: ${clean(x.projectsWorkedOn)}`] : [])] })),
    projects: [...p.professional.academicProjects, ...p.professional.otherProjects]
      .filter((x) => x.title)
      .map((x) => ({
        title: clean(x.title),
        when: clean(x.duration),
        sub: 'groupOrSingle' in x && x.groupOrSingle ? `${x.groupOrSingle} project` : '',
        lines: lines(x.description),
        tags: [x.technologies.map(clean).filter(Boolean).join(', '), clean(x.githubUrl)].filter(Boolean).join('  |  '),
      })),
    certifications: [
      ...c.offline.filter((x) => x.name).map((x) => ({ title: clean(x.name), sub: clean(x.organization), when: range(x.startDate, x.endDate) })),
      ...c.online.filter((x) => x.courseName).map((x) => ({ title: clean(x.courseName), sub: clean(x.platform), when: range(x.startDate, x.endDate) })),
    ],
    assessments: [
      ...c.employability.filter((x) => x.platform).map((x) => ({ title: clean(x.platform), right: x.score ? `Score ${clean(x.score)}` : '', when: month(x.heldOn) })),
      ...c.otherAssessments.filter((x) => x.name).map((x) => ({ title: clean(x.name), right: x.score ? `Score ${clean(x.score)}` : '', when: month(x.heldOn) })),
    ],
    achievements: c.achievements.filter((x) => x.name).map((x) => ({ title: clean(x.name), sub: clean(x.type), when: month(x.heldOn) })),
  };
}

// ───────────── Drawing ─────────────

type Style = { size: number; bold?: boolean; italic?: boolean; color: string };
const PT = 0.3528; // mm per point

/** Writes down a column, wrapping text and starting a new page (with `onPage`) when it runs out of room. */
class Pen {
  y: number;
  constructor(
    readonly doc: jsPDF,
    readonly x: number,
    readonly w: number,
    readonly top: number,
    readonly bottom: number,
    readonly onPage?: () => void,
    start?: number,
  ) {
    this.y = start ?? top;
  }
  private set(s: Style) {
    this.doc.setFont('helvetica', s.bold ? 'bold' : s.italic ? 'italic' : 'normal');
    this.doc.setFontSize(s.size);
    this.doc.setTextColor(s.color);
  }
  lh = (s: Style) => s.size * PT * 1.4;
  need(h: number) {
    if (this.y + h <= this.bottom) return;
    this.doc.addPage();
    this.onPage?.();
    this.y = this.top;
  }
  gap(mm: number) {
    this.y += mm;
  }
  /** Wrapped text; `bullet` draws a dot before the first line. */
  text(t: string, s: Style, o: { indent?: number; bullet?: string; align?: 'left' | 'center' } = {}) {
    if (!t) return;
    this.set(s);
    const indent = o.indent ?? 0;
    const rows = this.doc.splitTextToSize(t, this.w - indent) as string[];
    rows.forEach((row, i) => {
      this.need(this.lh(s));
      const base = this.y + s.size * PT * 0.95;
      if (o.align === 'center') this.doc.text(row, this.x + this.w / 2, base, { align: 'center' });
      else this.doc.text(row, this.x + indent, base);
      if (i === 0 && o.bullet) {
        this.doc.setFillColor(o.bullet);
        this.doc.circle(this.x + indent - 2.4, base - s.size * PT * 0.3, 0.55, 'F');
      }
      this.y += this.lh(s);
    });
  }
  /** "Label:  values" — the label bold, the values wrapping under themselves. */
  pair(label: string, value: string, s: Style) {
    this.set({ ...s, bold: true });
    const lw = this.doc.getTextWidth(`${label}:`) + 2;
    this.set(s);
    const rows = this.doc.splitTextToSize(value, this.w - lw) as string[];
    rows.forEach((row, i) => {
      this.need(this.lh(s));
      const base = this.y + s.size * PT * 0.95;
      if (i === 0) {
        this.set({ ...s, bold: true });
        this.doc.text(`${label}:`, this.x, base);
        this.set(s);
      }
      this.doc.text(row, this.x + lw, base);
      this.y += this.lh(s);
    });
  }
  /** A bold title with something on the right of the same line (dates). */
  titleRow(title: string, right: string, s: Style, rs: Style) {
    this.set(rs);
    const rw = right ? this.doc.getTextWidth(right) + 3 : 0;
    this.set(s);
    const rows = this.doc.splitTextToSize(title, this.w - rw) as string[];
    this.need(this.lh(s) * Math.min(rows.length, 2));
    rows.forEach((row, i) => {
      this.need(this.lh(s));
      const base = this.y + s.size * PT * 0.95;
      this.set(s);
      this.doc.text(row, this.x, base);
      if (i === 0 && right) {
        this.set(rs);
        this.doc.text(right, this.x + this.w, base, { align: 'right' });
      }
      this.y += this.lh(s);
    });
  }
}

type Look = { accent: string; ink: string; muted: string; body: number; title: number; heading: (p: Pen, t: string) => void };

/** One entry in the look's sizes: title + dates, where / score, bullet lines, tags. */
function entry(p: Pen, it: Item, l: Look) {
  p.need(p.lh({ size: l.title, color: l.ink }) * 2);
  p.titleRow(it.title, it.when ?? '', { size: l.title, bold: true, color: l.ink }, { size: l.body - 0.5, color: l.muted });
  const sub = [it.sub, it.right].filter(Boolean).join('  |  ');
  if (sub) p.text(sub, { size: l.body - 0.3, italic: true, color: l.muted });
  for (const x of it.lines ?? []) p.text(x, { size: l.body, color: l.ink }, { indent: 4, bullet: l.accent });
  if (it.tags) p.text(it.tags, { size: l.body - 0.6, color: l.muted });
  p.gap(1.8);
}

/** The main sections, in order, in a look. */
function body(p: Pen, r: ResumeData, l: Look, withSkills: boolean) {
  const section = (title: string, items: Item[]) => {
    if (!items.length) return;
    l.heading(p, title);
    for (const it of items) entry(p, it, l);
    p.gap(1);
  };
  if (r.summary) {
    l.heading(p, 'Profile');
    p.text(r.summary, { size: l.body, color: l.ink });
    p.gap(2.5);
  }
  section('Education', r.education);
  if (withSkills && r.skills.length) {
    l.heading(p, 'Skills');
    for (const [label, v] of r.skills) p.pair(label, v.join(', '), { size: l.body, color: l.ink });
    p.gap(2.5);
  }
  section('Internships', r.experience);
  section('Projects', r.projects);
  section('Certifications', r.certifications);
  section('Assessments', r.assessments);
  section('Achievements', r.achievements);
}

function classic(r: ResumeData) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const p = new Pen(doc, 18, 174, 16, 282);
  p.text(r.name, { size: 21, bold: true, color: '#17181B' }, { align: 'center' });
  p.gap(0.5);
  p.text(r.headline, { size: 10, color: '#45484F' }, { align: 'center' });
  p.text([...r.contact, ...r.links].join('   |   '), { size: 8.8, color: '#6B6F76' }, { align: 'center' });
  p.gap(2);
  doc.setDrawColor('#17181B');
  doc.setLineWidth(0.5);
  doc.line(18, p.y, 192, p.y);
  p.gap(4);
  const look: Look = {
    accent: '#17181B',
    ink: '#23252A',
    muted: '#6B6F76',
    body: 9.6,
    title: 10.4,
    heading: (pen, t) => {
      pen.need(14);
      pen.text(t.toUpperCase(), { size: 10.5, bold: true, color: '#17181B' });
      doc.setDrawColor('#C9CBD0');
      doc.setLineWidth(0.25);
      doc.line(18, pen.y + 0.3, 192, pen.y + 0.3);
      pen.gap(2.6);
    },
  };
  body(p, r, look, true);
  return doc;
}

function modern(r: ResumeData) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const SIDE = 64;
  const ACCENT = '#1D5D52';
  const panel = () => {
    doc.setFillColor(ACCENT);
    doc.rect(0, 0, SIDE, 297, 'F');
  };
  panel();
  // The side panel: name, contact, links, skills (first page).
  const s = new Pen(doc, 8, SIDE - 15, 16, 287, undefined);
  s.text(r.name, { size: 17, bold: true, color: '#FFFFFF' });
  s.gap(1);
  s.text(r.headline, { size: 8.8, color: '#CFE3DE' });
  s.gap(5);
  const side = (title: string, rows: string[]) => {
    if (!rows.length || s.y > 270) return;
    s.text(title.toUpperCase(), { size: 8.6, bold: true, color: '#FFFFFF' });
    doc.setDrawColor('#5E9488');
    doc.setLineWidth(0.25);
    doc.line(8, s.y + 0.2, SIDE - 7, s.y + 0.2);
    s.gap(2);
    for (const x of rows) if (s.y < 280) s.text(x, { size: 8.4, color: '#E7F1EE' });
    s.gap(4);
  };
  side('Contact', r.contact);
  side('Links', r.links);
  for (const [label, v] of r.skills) side(label, [v.join(', ')]);
  // The main column, flowing over pages (each new page gets the panel too).
  const p = new Pen(doc, SIDE + 9, 210 - SIDE - 9 - 14, 16, 282, panel);
  const look: Look = {
    accent: ACCENT,
    ink: '#23252A',
    muted: '#6B6F76',
    body: 9.4,
    title: 10.2,
    heading: (pen, t) => {
      pen.need(14);
      doc.setFillColor(ACCENT);
      doc.rect(pen.x, pen.y + 0.6, 1.4, 4.2, 'F');
      pen.text(t.toUpperCase(), { size: 10.5, bold: true, color: ACCENT }, { indent: 3.5 });
      pen.gap(2);
    },
  };
  body(p, r, look, false);
  return doc;
}

function compact(r: ResumeData) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const BAND = '#17181B';
  const ACCENT = '#B5602A';
  // The header band grows with the name, headline and contact lines it holds.
  const head: Array<[string, Style]> = [
    [r.name, { size: 19, bold: true, color: '#FFFFFF' }],
    [r.headline, { size: 9.2, color: '#D9DADD' }],
    [[...r.contact, ...r.links].join('   |   '), { size: 8.2, color: '#B6B8BD' }],
  ];
  const rowsOf = ([t, st]: [string, Style]) => {
    doc.setFont('helvetica', st.bold ? 'bold' : 'normal');
    doc.setFontSize(st.size);
    return t ? (doc.splitTextToSize(t, 182) as string[]).length * st.size * PT * 1.4 : 0;
  };
  const band = Math.max(34, 9 + head.reduce((n, x) => n + rowsOf(x), 0) + 6);
  doc.setFillColor(BAND);
  doc.rect(0, 0, 210, band, 'F');
  const h = new Pen(doc, 14, 182, 9, band);
  for (const [t, st] of head) h.text(t, st);
  const p = new Pen(doc, 14, 182, 14, 285, undefined, band + 7);
  const look: Look = {
    accent: ACCENT,
    ink: '#23252A',
    muted: '#6B6F76',
    body: 8.9,
    title: 9.6,
    heading: (pen, t) => {
      pen.need(12);
      pen.text(t.toUpperCase(), { size: 9.6, bold: true, color: ACCENT });
      doc.setDrawColor(ACCENT);
      doc.setLineWidth(0.4);
      doc.line(14, pen.y + 0.2, 14 + doc.getTextWidth(t.toUpperCase()), pen.y + 0.2);
      pen.gap(2.2);
    },
  };
  body(p, r, look, true);
  return doc;
}

/** The resume as a PDF in the template. */
export function resumePdf(t: ResumeTemplate, r: ResumeData): jsPDF {
  return t === 'modern' ? modern(r) : t === 'compact' ? compact(r) : classic(r);
}

export const resumeFileName = (r: ResumeData) => `${r.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'Resume'}-Resume.pdf`;
