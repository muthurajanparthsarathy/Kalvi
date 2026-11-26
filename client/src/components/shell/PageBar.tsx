import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';
import { cx } from '@/lib/format';

/** Sheet top bar: breadcrumb + right-hand actions (one primary per view). */
export function PageBar({ crumbs, meta, actions, className, platform }: { crumbs: Array<string | { label: string; href: string }>; meta?: ReactNode; actions?: ReactNode; className?: string; platform?: boolean }) {
  return (
    <div className={cx('flex h-[52px] shrink-0 items-center gap-3 border-b border-line', platform ? 'px-7' : 'px-6', 'max-[900px]:px-4', className)}>
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-13 text-ink-3">
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1;
          const label = typeof c === 'string' ? c : c.label;
          return (
            <Fragment key={i}>
              {i > 0 && <em className="not-italic text-ink-6">/</em>}
              {last ? (
                <b className="truncate font-medium text-ink" aria-current="page">
                  {label}
                </b>
              ) : typeof c === 'string' ? (
                <span className="truncate">{label}</span>
              ) : (
                <Link href={c.href} className="truncate text-link transition-colors hover:text-[#1d4ed8] hover:underline hover:underline-offset-2">
                  {label}
                </Link>
              )}
            </Fragment>
          );
        })}
      </nav>
      {meta && <span className="lbl num max-[700px]:hidden">{meta}</span>}
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Standard page heading block inside the sheet. */
export function PageHead({ eyebrow, title, children, right }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1.5">
        {eyebrow && <span className="lbl">{eyebrow}</span>}
        <h1 className="text-22 font-semibold leading-7 tracking-[-.012em]">{title}</h1>
        {children && <p className="max-w-[760px] text-14 text-ink-3">{children}</p>}
      </div>
      {right}
    </div>
  );
}
