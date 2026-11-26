'use client';

/**
 * A student's way round a course: one bar across the top of its pages — Back, the crumbs (LMS / My courses / the course /
 * the page) and their four course pages (Course content, My grades, Attendance, Feedback), the one open underlined in
 * green. The lesson page puts the same four links in its own top row. The links are hidden for now (CourseSections.tsx
 * SHOW_LEARNER_LINKS); the pages themselves are all still there.
 */
import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { SECTION, sectionHref, sectionLabel, type CourseSection } from './CourseHub';

/** The LMS green: links in the crumbs, the page open. */
export const LMS_GREEN = '#1A7A35';

/** The course's pages a student has, each an icon and its name; the one open in green, underlined at the bar's foot. */
export function LearnerLinks({ courseId, sections, current, base, tree }: { courseId: string; sections: CourseSection[]; current: CourseSection; base: string; tree: boolean }) {
  return (
    <nav aria-label="Course pages" className="flex items-stretch gap-0.5 self-stretch">
      {sections.map((s) => {
        const on = s === current;
        const label = sectionLabel(s, true, tree);
        return (
          <Link
            key={s}
            href={sectionHref(courseId, s, base)}
            aria-current={on ? 'page' : undefined}
            title={label}
            className={cx('relative inline-flex items-center gap-2 rounded-[5px] px-3 text-[14px] outline-none transition-colors focus-visible:shadow-focus max-[700px]:px-2.5', on ? 'font-semibold' : 'text-ink-2 hover:text-ink')}
            style={on ? { color: LMS_GREEN } : undefined}
          >
            <Icon name={SECTION[s].icon} size={17} strokeWidth={1.6} className="shrink-0" />
            <span className="max-[1100px]:sr-only">{label}</span>
            {on && <span aria-hidden="true" className="absolute inset-x-1.5 bottom-0 h-[2.5px] rounded-full" style={{ background: LMS_GREEN }} />}
          </Link>
        );
      })}
    </nav>
  );
}

/** The bar: Back, a thin divider, the crumbs — then what goes on the right (a student's course pages). */
export function CourseBar({ onBack, crumbs, right }: { onBack: () => void; crumbs: Array<string | { label: string; href: string }>; right?: ReactNode }) {
  return (
    <header className="flex h-[52px] shrink-0 items-stretch gap-3 border-b border-line bg-white pl-6 pr-4 max-[900px]:gap-2 max-[900px]:px-3">
      <div className="flex min-w-0 flex-1 items-center gap-3 max-[900px]:gap-2.5">
        <button type="button" onClick={onBack} className="inline-flex shrink-0 items-center gap-2 rounded-[5px] py-1 text-[14px] font-medium text-ink outline-none transition-colors hover:text-ink-3 focus-visible:shadow-focus">
          <Icon name="arrowLeft" size={17} strokeWidth={1.8} />
          <span className="max-[480px]:sr-only">Back</span>
        </button>
        <span aria-hidden="true" className="h-5 w-px shrink-0 bg-[#E2E2E2]" />
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[14px] text-ink-3">
          {crumbs.map((c, i) => {
            const last = i === crumbs.length - 1;
            const label = typeof c === 'string' ? c : c.label;
            // On a phone the crumbs keep to the course and the page — Back leads further out.
            const far = i < crumbs.length - 2 && 'max-[700px]:hidden';
            return (
              <Fragment key={i}>
                {i > 0 && (
                  <span aria-hidden="true" className={cx('text-ink-5', far)}>
                    /
                  </span>
                )}
                {last ? (
                  <span aria-current="page" className="min-w-0 truncate font-semibold text-ink">
                    {label}
                  </span>
                ) : typeof c === 'string' ? (
                  <span className={cx('shrink-0', far)}>{label}</span>
                ) : (
                  <Link href={c.href} className={cx('min-w-[3ch] max-w-[40%] shrink truncate rounded-[4px] outline-none hover:underline hover:underline-offset-2 focus-visible:shadow-focus', far)} style={{ color: LMS_GREEN }}>
                    {label}
                  </Link>
                )}
              </Fragment>
            );
          })}
        </nav>
      </div>
      {right && <div className="flex shrink-0 items-stretch">{right}</div>}
    </header>
  );
}
