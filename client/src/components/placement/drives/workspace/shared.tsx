'use client';

/** Pieces shared by the drive workspace tabs: data, filter helpers, the student cell, "Showing" badges, skeleton rows. */
import Link from 'next/link';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Dialog, PersonPhoto, Skeleton, type MultiOption } from '@/components/ui';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { ELIG_LABEL, type Candidate } from '@/lib/placementDrives';
import styles from './workspace.module.css';

export type WorkspaceTab = 'overview' | 'candidates' | 'finalized' | 'schedule' | 'results' | 'view' | 'report';
export const PAGE_SIZES = [25, 50, 100];
export const OUTCOME_TONE: Record<string, 'ok' | 'danger' | 'progress' | 'neutral'> = { FINAL_SELECTED: 'ok', NOT_SELECTED: 'danger', IN_PROGRESS: 'progress', NOT_PARTICIPATED: 'neutral' };

/** Refresh everything that shows this drive (workspace queries, drive lists, summaries). */
export const invalidateDrive = (qc: QueryClient, id: string) =>
  void qc.invalidateQueries({ queryKey: ['placement', 'drives'], predicate: (q) => q.queryKey.includes(id) || ['list', 'all-list', 'summary'].includes(String(q.queryKey[2])) });

type CandidatePage = { items: Candidate[]; total: number };

/** Every candidate of the drive (the endpoint pages at 500). Tabs filter locally, so counts never shift while filtering. */
export function useDriveCandidates(driveId: string) {
  return useQuery({
    queryKey: ['placement', 'drives', 'candidates', driveId, 'all'],
    queryFn: async () => {
      const get = (page: number) => api.get<CandidatePage>(`/placement/drives/${driveId}/candidates`, { page, pageSize: 500 });
      const first = await get(1);
      const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / 500) - 1) }, (_, i) => get(i + 2)));
      return [first, ...rest].flatMap((p) => p.items);
    },
  });
}

/** One accepted student's published result per round (keyed by round number) and their final outcome. */
export type MatrixRow = { userId: string; name: string; image?: string | null; roll: string | null; degree: string; department: string; batch: string; section: string; staffStatus: string; cells: Record<string, string>; outcome: string };
export type Matrix = { rounds: Array<{ no: number; name: string; publishedAt: string | null }>; items: MatrixRow[] };
/** The results grid (Final results and Report tabs share it). */
export const useResultsMatrix = (driveId: string) => useQuery({ queryKey: ['placement', 'drives', 'matrix', driveId], queryFn: () => api.get<Matrix>(`/placement/drives/${driveId}/results`) });
export const cellOf = (x: MatrixRow, no: number) => x.cells[String(no)] ?? 'NOT_PARTICIPATED';
/** Best first: the ascending order of result and outcome columns. */
export const CELL_RANK: Record<string, number> = { SELECTED: 0, NOT_UPDATED: 1, NOT_SELECTED: 2, NOT_ATTENDED: 3, NOT_PARTICIPATED: 4 };
export const OUTCOME_RANK: Record<string, number> = { FINAL_SELECTED: 0, IN_PROGRESS: 1, NOT_SELECTED: 2, NOT_PARTICIPATED: 3 };

// ── Filters ──

const unique = (values: Array<string | null | undefined>) => [...new Set(values.filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

/** Multi-select options with counts. With `labels`, its keys (minus `skip`) set the order and wording. */
export function optionsOf<T>(rows: T[], get: (x: T) => string, labels?: Record<string, string>, skip: string[] = []): MultiOption[] {
  const values = labels ? Object.keys(labels).filter((k) => !skip.includes(k)) : unique(rows.map(get));
  return values.map((v) => ({ value: v, label: labels?.[v] ?? v, count: rows.filter((x) => get(x) === v).length }));
}
export const pass = (picked: string[], value: string) => !picked.length || picked.includes(value);
export const matchesPerson = (q: string, x: { name: string; roll: string | null }) => {
  const t = q.trim().toLowerCase();
  return !t || x.name.toLowerCase().includes(t) || (x.roll ?? '').toLowerCase().includes(t);
};
export const byRoll = (a: { roll: string | null; name: string }, b: { roll: string | null; name: string }) => (a.roll ?? a.name).localeCompare(b.roll ?? b.name, undefined, { numeric: true });
export const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
export const deptOf = (x: { degree: string; department: string }) => `${x.degree} · ${x.department}`;
/** A student's section, or "—" when they have none. */
export const sectionOf = (x: { section?: string | null }) => (x.section && x.section !== '—' ? x.section : '—');
/** Section filter options; students without a section are grouped as "No section". */
export const sectionOptions = <T extends { section?: string | null }>(rows: T[]): MultiOption[] =>
  optionsOf(rows, sectionOf).map((o) => (o.value === '—' ? { ...o, label: 'No section' } : o));

/** "Eligible" · "Eligible, Accepted" · "3 statuses" — the badge for one active filter. */
export const pickedText = (picked: string[], labelOf: (v: string) => string, noun: string) => (picked.length <= 2 ? picked.map(labelOf).join(', ') : `${picked.length} ${noun}`);

/** No tone = an active filter (teal); `plain` = a neutral tally. */
export type Badge = { key: string; text: string; tone?: 'ok' | 'danger' | 'warn' | 'plain' };

/** "Showing" line — plain information badges (active filters, or a tally) and how many rows show. */
export function Showing({ badges, shown, total, noun, children }: { badges: Badge[]; shown?: number; total?: number; noun?: string; children?: ReactNode }) {
  const tone = { ok: styles.badgeOk, danger: styles.badgeDanger, warn: styles.badgeWarn, plain: undefined };
  return (
    <div className={styles.showing} aria-live="polite">
      <span className={styles.showingLabel}>Showing</span>
      {badges.map((b) => (
        <span key={b.key} className={cx(styles.badge, b.tone ? tone[b.tone] : styles.badgeActive)}>{b.text}</span>
      ))}
      {children}
      {shown !== undefined && total !== undefined && (
        <span className={styles.showingCount}><strong>{fmt.int(shown)}</strong> of {fmt.int(total)} {noun}</span>
      )}
    </div>
  );
}

// ── Cells ──

/** Profile photo (a vector bust when there's none), then the name (opens the student's placement profile) over the roll number. */
export function StudentCell({ userId, name, roll, image, children }: { userId: string; name: string; roll: string | null; image?: string | null; children?: ReactNode }) {
  return (
    <div className={styles.studentRow}>
      <PersonPhoto name={name} src={image} size={30} className={styles.studentPhoto} />
      <div className={styles.student}>
        <Link href={`/placement/registrations/${userId}`} className={styles.studentName} title={`Open ${name}’s profile`}>{name}</Link>
        <span className={styles.sub}>{roll ? <code>{roll}</code> : 'No roll number'}</span>
        {children}
      </div>
    </div>
  );
}

/**
 * "Show filters" / "Hide filters" (or its own `label`): opens a row of filters; teal with a count while filters are on.
 * `strong`: dark like the page's main button, so people notice it.
 */
export function FiltersToggle({ open, onToggle, active, controls, label, strong }: { open: boolean; onToggle: () => void; active: number; controls: string; label?: string; strong?: boolean }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={controls} onClick={onToggle} className={cx(styles.filterButton, active > 0 && styles.filterButtonOn, open && styles.filterButtonOpen, strong && styles.filterButtonStrong)}>
      <Icon name="filter" size={13} />
      {label ?? (open ? 'Hide filters' : 'Show filters')}
      {active > 0 && <span className={styles.filterCount}>{active}</span>}
      <Icon name="chevDown" size={13} className={cx(styles.filterChev, open && 'rotate-180')} />
    </button>
  );
}

/** Column heading with a smaller second line — names both lines of a two-line cell (e.g. Student over Roll no.). */
export function HeadPair({ top, sub }: { top: string; sub: string }) {
  return (
    <span className={styles.headPair}>
      <span>{top}</span>
      <small>{sub}</small>
    </span>
  );
}
/** Headings for StudentCell and ProgrammeCell. */
export const StudentHead = () => <HeadPair top="Student" sub="Roll no." />;
export const ProgrammeHead = () => <HeadPair top="Degree · Dept" sub="Batch · Section" />;

// ── Sortable headings ──

export type SortDir = 'asc' | 'desc';
export type TableSort = { key: string; dir: SortDir };

/** Column sorting: a new column sorts ascending, clicking the same column again reverses it. */
export function useTableSort(initial: TableSort) {
  const [sort, setSort] = useState(initial);
  const toggle = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  /** `aria-sort` for a heading that sorts by any of `keys`. */
  const ariaSort = (...keys: string[]) => (keys.includes(sort.key) ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined);
  return { sort, toggle, ariaSort };
}

/** Heading button with up/down arrows; the arrow of the current direction is dark. `sub` = the smaller second line of a two-line heading. */
export function SortButton({ label, sortKey, sort, onSort, title, sub, children }: { label: string; sortKey: string; sort: TableSort; onSort: (key: string) => void; title?: string; sub?: boolean; children?: ReactNode }) {
  const on = sort.key === sortKey;
  const dir = on ? sort.dir : undefined;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      title={title ?? (on ? `Sorted by ${label.toLowerCase()} — click to reverse` : `Sort by ${label.toLowerCase()}`)}
      aria-label={`Sort by ${label}${dir ? (dir === 'asc' ? ', sorted ascending' : ', sorted descending') : ''}`}
      className={cx(styles.sortButton, sub && styles.sortSub, on && styles.sortButtonOn)}
    >
      <span className={styles.sortLabel}>{children ?? label}</span>
      <svg viewBox="0 0 7 11" aria-hidden="true" className={styles.sortArrows}>
        <path d="M3.5 0 7 4.5H0z" className={cx(dir === 'asc' && styles.sortArrowOn)} />
        <path d="M3.5 11 0 6.5h7z" className={cx(dir === 'desc' && styles.sortArrowOn)} />
      </svg>
    </button>
  );
}

/** A two-line heading where each line sorts its own value (e.g. Student by name, Roll no. by roll number). */
export function SortPair({ top, sub, sort, onSort }: { top: { key: string; label: string }; sub: { key: string; label: string }; sort: TableSort; onSort: (key: string) => void }) {
  return (
    <span className={styles.headPair}>
      <SortButton label={top.label} sortKey={top.key} sort={sort} onSort={onSort} />
      <SortButton label={sub.label} sortKey={sub.key} sort={sort} onSort={onSort} sub />
    </span>
  );
}

/** Degree · department over the batch. */
export function ProgrammeCell({ x }: { x: { degree: string; department: string; batch: string; section?: string } }) {
  return (
    <div className={styles.stack}>
      <span className="truncate">{deptOf(x)}</span>
      <span className={styles.sub}>{[x.batch, x.section].filter((v) => v && v !== '—').join(' · ')}</span>
    </div>
  );
}

export function TableLoading({ label, rows = 6 }: { label: string; rows?: number }) {
  return (
    <div className={styles.loading} aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={styles.skeletonRow}>
          <Skeleton w={22} h={10} />
          <div className={styles.skeletonText}><Skeleton w={['42%', '34%', '48%'][i % 3]} h={10} /><Skeleton w="22%" h={8} /></div>
          <Skeleton w={110} h={10} />
          <Skeleton w={80} h={10} />
          <Skeleton w={90} h={10} />
        </div>
      ))}
    </div>
  );
}

/** Every criterion for one student: passed, failed, or couldn't be checked. */
export function EligibilityDialog({ candidate, onClose }: { candidate: Candidate | null; onClose: () => void }) {
  const c = candidate;
  return (
    <Dialog open={!!c} onClose={onClose} title={c ? `${c.name} — eligibility` : ''} description={!c ? undefined : c.markedAt ? `Marked eligible by ${c.markedBy ?? 'the placement cell'} on ${fmt.date(c.markedAt)}` : `${ELIG_LABEL[c.eligibility]} · criteria version ${c.criteriaVersion}`}>
      <ul className={styles.why}>
        {c?.reasons.map((r) => (
          <li key={r.criterion + r.text}>
            <span className={cx(styles.whyIcon, r.status === 'pass' ? styles.whyPass : r.status === 'fail' ? styles.whyFail : styles.whyUnknown)} aria-hidden="true">
              <Icon name={r.status === 'pass' ? 'check' : r.status === 'fail' ? 'x' : 'info'} size={10} strokeWidth={3} />
            </span>
            <span><b>{r.criterion}:</b> {r.text}</span>
          </li>
        ))}
        {!c?.reasons.length && <li className={styles.muted}>No criteria apply.</li>}
      </ul>
    </Dialog>
  );
}
