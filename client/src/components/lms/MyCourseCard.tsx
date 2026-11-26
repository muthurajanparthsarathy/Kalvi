'use client';

/**
 * LMS → My courses: a course as a card. A softly tinted strip — the course's logo (Python, C++ and Java by their own
 * marks; any other course its picture, or a book) and its code — then its title, who it's for (programme · batch ·
 * semester · section, only what's set) and who teaches it; at the foot how the student stands with its assignments (a
 * teacher: work to mark) and Open course; staff get Actions at the end of the teachers' line — the course's own
 * pages, as a choice. Open course is the
 * card's link (/lms/my/<id>) — it covers the whole card, so
 * a click anywhere opens it; while a student has feedback to give — a published form open and unanswered — a pill in
 * the strip, before the course code, goes to it (/lms/my/<id>/feedback), over the card's link, not through it.
 */
import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import type { MyCourse } from '@/lib/lms';
import { CourseStatusPill, dueLabel } from './Bits';
import { CourseHubDialog } from './CourseHub';

type Lang = 'python' | 'cpp' | 'java';
/** A language named in a course's title or subject: "C++ Foundation", "Problem Solving with Python", "Java Fundamental". */
const NAMED: Array<[Lang, RegExp]> = [
  ['cpp', /c\+\+|\bcpp\b/i],
  ['python', /\bpython\b/i],
  ['java', /\bjava\b/i],
];
const CONFIGURED: Record<string, Lang> = { python: 'python', cpp: 'cpp', 'c++': 'cpp', java: 'java' };

/** The course's language: named in its title or subject — or else its one test language, when it has just one. */
export function courseLanguage(c: Pick<MyCourse, 'title' | 'subjectName' | 'subject' | 'languages'>): Lang | null {
  const words = `${c.title} ${c.subjectName ?? ''} ${c.subject?.name ?? ''}`;
  for (const [lang, re] of NAMED) if (re.test(words)) return lang;
  const set = (c.languages ?? []).map((l) => CONFIGURED[l.toLowerCase()]);
  return set.length === 1 && set[0] ? set[0] : null;
}

/** Each look: the strip's tint, the colour of its faint lines, and their pattern. */
const LOOK: Record<Lang | 'other', { tint: string; line: string; pattern: 'hex' | 'arc' }> = {
  python: { tint: '#E9F3FB', line: '#3776AB', pattern: 'hex' },
  cpp: { tint: '#ECEDFB', line: '#4D5BC4', pattern: 'hex' },
  java: { tint: '#FDF4E6', line: '#C27B2A', pattern: 'arc' },
  other: { tint: '#F2F4EF', line: '#6F7A68', pattern: 'hex' },
};

// ───────────── Marks ─────────────

/** The Python mark: the blue snake, and the yellow one turned round it. */
function PythonMark({ size }: { size: number }) {
  // Gradient ids of plain letters and digits — useId's own may not do in url(#…).
  const id = `py${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const snake = 'M54.9 0C26.8 0 28.6 12.2 28.6 12.2l.03 12.6h26.8v3.8H18S0 26.6 0 55c0 28.4 15.7 27.4 15.7 27.4h9.4V69.2s-.5-15.7 15.4-15.7h26.6s14.9.2 14.9-14.4V14.9S84.3 0 54.9 0zM40.1 8.5a4.8 4.8 0 1 1 0 9.6 4.8 4.8 0 0 1 0-9.6z';
  return (
    <svg viewBox="0 0 110.7 110" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5A9FD4" />
          <stop offset="1" stopColor="#306998" />
        </linearGradient>
        <linearGradient id={`${id}y`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFD43B" />
          <stop offset="1" stopColor="#FFE873" />
        </linearGradient>
      </defs>
      <path fill={`url(#${id}b)`} fillRule="evenodd" d={snake} />
      <path fill={`url(#${id}y)`} fillRule="evenodd" d={snake} transform="rotate(180 55.35 55)" />
    </svg>
  );
}

/** The C++ mark: a three-faced hexagon with a white C and ++. */
function CppMark({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <path fill="#00599C" d="M32 2 6 17v30l26 15 4-30z" />
      <path fill="#659AD2" d="M32 2l26 15v15H36z" />
      <path fill="#004482" d="M36 32h22v15L32 62z" />
      <path fill="none" stroke="#fff" strokeWidth="7" d="M38.5 23.6A13 13 0 1 0 38.5 40.4" />
      <path fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" d="M41.5 32h6M44.5 29v6M49.5 32h6M52.5 29v6" />
    </svg>
  );
}

/** The Java mark: red steam over a blue cup on its saucer. */
function JavaMark({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path stroke="#E2382B" strokeWidth="3.4" d="M33.5 4c-8.5 6.5 5.5 10.5-2.5 18-3.5 3.3 1.5 6.5 1 10" />
      <path stroke="#E2382B" strokeWidth="2.6" d="M40.5 14c-4.5 3 1.5 5.5-.5 9.5" />
      <path stroke="#3870B2" strokeWidth="2.6" d="M19.5 37.5c3.5 2.2 21.5 2.2 25 0M21 43.5c3.5 1.9 19.5 1.9 23 0M23 49.5c3.2 1.6 15.8 1.6 19 0M44.5 38.5c5.5-1.6 7.6 2.6 3.8 5.8-1.7 1.4-3.8 2-5.8 2.2M14 55c5 3.2 32 3.2 37 0M24.5 60.3c4.5 1 11.5 1 16 0" />
    </svg>
  );
}

/** The strip's faint lines on its right: a few hexagons, or arcs. */
function StripLines({ pattern, color }: { pattern: 'hex' | 'arc'; color: string }) {
  // Pointy-top hexagons of radius 24 in a honeycomb, centred on the strip's middle line.
  const hex = (cx: number, cy: number) => `M${cx} ${cy - 24}l20.8 12v24L${cx} ${cy + 24}l-20.8-12v-24z`;
  return (
    <svg aria-hidden="true" viewBox="0 0 320 64" preserveAspectRatio="xMaxYMid slice" className="pointer-events-none absolute inset-y-0 right-0 h-full w-[82%]" fill="none" stroke={color} strokeOpacity={0.13} strokeWidth={1}>
      {pattern === 'hex' ? (
        <>
          <path d={hex(96, 32)} />
          <path d={hex(137.6, 32)} />
          <path d={hex(179.2, 32)} />
          <path d={hex(116.8, -4)} />
          <path d={hex(158.4, 68)} />
          <path d="M200 20l34-20M200 44l38 22" />
        </>
      ) : (
        <>
          <circle cx="340" cy="80" r="44" />
          <circle cx="340" cy="80" r="76" />
          <circle cx="340" cy="80" r="108" />
          <circle cx="340" cy="80" r="140" />
          <path d="M150 64c30-40 70-58 120-60" />
        </>
      )}
    </svg>
  );
}

/** The strip's logo: the language's mark; else the course's own picture; else a book. */
function CourseMark({ c, lang }: { c: MyCourse; lang: Lang | null }) {
  if (lang === 'python') return <PythonMark size={44} />;
  if (lang === 'cpp') return <CppMark size={46} />;
  if (lang === 'java') return <JavaMark size={48} />;
  // eslint-disable-next-line @next/next/no-img-element
  if (c.image) return <img src={c.image} alt="" className="h-10 w-10 rounded-[8px] border border-white/70 object-cover" />;
  return (
    <span className="flex h-10 w-10 items-center justify-center rounded-[8px] bg-white/70 text-ink-3">
      <Icon name="book" size={22} strokeWidth={1.6} />
    </span>
  );
}

/**
 * Straight to the course's feedback — a pill in the strip, before the course code. It is there only while there is
 * feedback to give: a form their teachers have published that is taking answers and they haven't answered. Once it's
 * answered, or closed, the pill goes. It sits over the card's own link, so it takes the click itself.
 */
function FeedbackButton({ c }: { c: MyCourse }) {
  const waiting = c.feedback?.toAnswer ?? 0;
  if (!waiting) return null;
  return (
    <Link
      href={`/lms/my/${c.id}/feedback`}
      className="relative z-10 inline-flex h-[28px] min-w-0 shrink items-center gap-1.5 rounded-full border border-[#F2D6E7] bg-[#FDEBF6] px-2.5 text-[12.5px] font-semibold text-[#A33A84] outline-none transition-colors hover:border-[#E8BED7] hover:bg-[#FBE0EF] focus-visible:ring-2 focus-visible:ring-[#A33A84]/40"
    >
      <Icon name="sparkle" size={14} strokeWidth={1.9} className="shrink-0 text-[#A33A84]" />
      <span className="truncate">Give feedback</span>
      {waiting > 1 && (
        <span className="num inline-flex h-[17px] min-w-[17px] shrink-0 items-center justify-center rounded-full bg-[#A33A84] px-1 text-[11px] font-semibold text-white" aria-label={fmt.plural(waiting, 'form')}>
          {waiting}
        </span>
      )}
    </Link>
  );
}

// ───────────── The card ─────────────

/** How it stands, at the foot: a student's assignments handed in; a teacher's work to mark. */
function standing(c: MyCourse): { icon: IconName; text: string; tone: string; iconTone: string; hint?: string } {
  if (c.role === 'STUDENT') {
    const p = c.progress ?? { done: 0, total: 0 };
    const hint = c.next ? `Next: ${c.next.title} · ${dueLabel(c.next.dueAt)}` : undefined;
    if (!p.total) return { icon: 'file', text: 'No assignments yet', tone: 'text-ink-3', iconTone: 'text-ink-4' };
    if (p.done >= p.total) return { icon: 'circleCheck', text: `${p.done} of ${p.total} handed in`, tone: 'text-ink-2', iconTone: 'text-[#1F8A3E]', hint };
    return { icon: 'clipboard', text: `${p.done} of ${p.total} handed in`, tone: 'text-ink-2', iconTone: 'text-ink-3', hint };
  }
  if (c.toMark) return { icon: 'clipboard', text: `${fmt.int(c.toMark)} to mark`, tone: 'font-medium text-warn-text', iconTone: 'text-warn-text' };
  if (!c.activities) return { icon: 'file', text: 'No assignments yet', tone: 'text-ink-3', iconTone: 'text-ink-4' };
  return { icon: 'user', text: fmt.plural(c.students, 'student'), tone: 'text-ink-3', iconTone: 'text-ink-4' };
}

/** A line under the title: its icon, then the words (they wrap under each other, not under the icon). */
const Meta = ({ icon, id, children }: { icon: IconName; id?: string; children: ReactNode }) => (
  <p id={id} className="flex items-start gap-2 text-[13.5px] leading-5 text-ink-3">
    <Icon name={icon} size={17} strokeWidth={1.6} className="mt-[1.5px] shrink-0 text-ink-3" />
    <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
  </p>
);

export function MyCourseCard({ c }: { c: MyCourse }) {
  const id = useId();
  const lang = courseLanguage(c);
  const look = LOOK[lang ?? 'other'];
  const s = standing(c);
  const teachers = c.teachers.join(', ');
  // Staff only: Actions opens the course's own pages — what the person may see of them comes from the dialog.
  const [hub, setHub] = useState(false);
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-[10px] border border-[#E6E5E1] bg-white shadow-[0_1px_2px_rgba(23,24,27,.03)] transition-[border-color,box-shadow] hover:border-[#D2D1CB] hover:shadow-[0_2px_10px_rgba(23,24,27,.06)] focus-within:border-[#1A7A35] focus-within:shadow-[0_0_0_3px_rgba(26,122,53,.22)]">
      <div className="relative flex h-[64px] shrink-0 items-center gap-3 overflow-hidden px-4" style={{ background: look.tint }}>
        <StripLines pattern={look.pattern} color={look.line} />
        <span className="relative flex shrink-0 items-center">
          <CourseMark c={c} lang={lang} />
        </span>
        <span className="relative ml-auto flex min-w-0 items-center gap-2">
          <FeedbackButton c={c} />
          {c.role !== 'STUDENT' && c.status !== 'PUBLISHED' && <CourseStatusPill status={c.status} />}
          <span className="num shrink-0 truncate text-[14.5px] font-semibold tracking-[.01em] text-ink">{c.code}</span>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 px-4 pb-4 pt-3.5">
        <h3 id={`${id}-title`} className="text-[18px] font-semibold leading-snug tracking-[-0.01em] text-ink [overflow-wrap:anywhere]">
          {c.title}
        </h3>
        {c.group && (
          <Meta icon="cap" id={`${id}-group`}>
            {c.group}
          </Meta>
        )}
        {/* Who teaches it, and — for staff — the course's own pages at the other end of that line. */}
        {(teachers || c.role !== 'STUDENT') && (
          <span className="flex min-w-0 items-center justify-between gap-2">
            {teachers ? (
              <Meta icon="user" id={`${id}-who`}>
                {teachers}
              </Meta>
            ) : (
              <span />
            )}
            {/* Staff: the same choice of pages as LMS → Courses → Manage. A student has only their course. */}
            {c.role !== 'STUDENT' && (
              <button
                type="button"
                aria-haspopup="dialog"
                title={`${c.code} — choose an action`}
                onClick={() => setHub(true)}
                className="relative z-10 inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-[7px] border border-[#DDDCD7] bg-white px-2.5 text-[13px] font-semibold text-ink-2 outline-none transition-colors hover:border-[#C5C4BE] hover:bg-[#F5F6F2] hover:text-ink focus-visible:ring-2 focus-visible:ring-[#1A7A35]/35"
              >
                <Icon name="nav" size={13} strokeWidth={1.9} className="shrink-0 text-ink-3" />
                Actions
              </button>
            )}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-[#EEEDE9] px-4 py-[13px]">
        <span id={`${id}-status`} title={s.hint} className={cx('flex min-w-0 items-center gap-2 text-[13.5px]', s.tone)}>
          <Icon name={s.icon} size={17} strokeWidth={1.7} className={cx('shrink-0', s.iconTone)} />
          <span className="truncate">{s.text}</span>
        </span>
        {/* The card's own link: its ::after covers the card, so a click anywhere but the buttons opens the course. */}
        <Link
          href={`/lms/my/${c.id}`}
          id={`${id}-open`}
          aria-labelledby={`${id}-open ${id}-title`}
          aria-describedby={cx(c.group && `${id}-group`, teachers && `${id}-who`, `${id}-status`)}
          className="inline-flex shrink-0 items-center gap-1.5 text-[14px] font-semibold text-[#1A7A35] outline-none transition-colors after:absolute after:inset-0 after:content-[''] group-hover:text-[#12602A]"
        >
          Open course
          <Icon name="arrowRight" size={16} strokeWidth={2} className="transition-transform duration-150 group-hover:translate-x-0.5" />
        </Link>
      </div>
      {hub && (
        <CourseHubDialog
          course={{ id: c.id, code: c.code, title: c.title, layout: c.layout, followsCurriculum: c.followsCurriculum, syllabusDone: c.syllabusDone, outline: c.outline, resources: c.resources, activities: c.activities, students: c.students, toMark: c.toMark }}
          base="/lms/my"
          onClose={() => setHub(false)}
        />
      )}
    </article>
  );
}

/** The cards: three across, two on a tablet, one on a phone — a row's cards one height, their feet in line. */
export function MyCourseGrid({ items }: { items: MyCourse[] }) {
  return (
    <ul className="grid grid-cols-3 gap-3.5 max-[1100px]:grid-cols-2 max-[640px]:grid-cols-1">
      {items.map((c) => (
        <li key={c.id} className="min-w-0">
          <MyCourseCard c={c} />
        </li>
      ))}
    </ul>
  );
}
