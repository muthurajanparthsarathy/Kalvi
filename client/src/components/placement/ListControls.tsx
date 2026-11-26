'use client';

/**
 * Toolbar and row controls shared by Placement list pages (Companies, Drives): search field with a "/" shortcut,
 * icon dropdown, the "⋯" row menu (portalled, never clipped) and a rows-per-page pager.
 */
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import { Popover, Select } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import styles from './ListControls.module.css';

/** Search box styled like the sidebar's "Search or jump to"; "/" anywhere on the page focuses it. */
export function SearchField({ value, onChange, label, placeholder, className }: { value: string; onChange: (v: string) => void; label: string; placeholder: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.key !== '/' || event.metaKey || event.ctrlKey || target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      ref.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <label className={cx(styles.search, className)}>
      <Icon name="search" size={14} />
      <input ref={ref} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
      {value ? (
        <button type="button" aria-label="Clear search" onClick={() => (onChange(''), ref.current?.focus())} className={styles.searchClear}><Icon name="x" size={12} /></button>
      ) : (
        <kbd className="kbd">/</kbd>
      )}
    </label>
  );
}

/** Toolbar dropdown with a leading icon; tinted while it narrows the list. */
export function ToolbarSelect({ icon, label, value, onChange, active, className, children }: { icon: IconName; label: string; value: string; onChange: (v: string) => void; active?: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cx(styles.selectControl, active && styles.selectActive, className)}>
      <Icon name={icon} size={13} className={styles.selectIcon} />
      <Select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>{children}</Select>
    </div>
  );
}

/** "Clear" link shown while any filter is on. */
export const ClearFilters = ({ onClick }: { onClick: () => void }) => (
  <button type="button" onClick={onClick} className={styles.clearFilters}><Icon name="x" size={12} />Clear</button>
);

/** "⋯" row menu, portalled so the table's scroll box never clips it. */
export function RowMenu({ label, children }: { label: string; children: (close: () => void) => ReactNode }) {
  return (
    <Popover
      label={label}
      role="menu"
      align="right"
      width={196}
      className={styles.menu}
      trigger={({ open, toggle, ref }) => (
        <button ref={ref} type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} title="More actions" onClick={toggle} className={cx(styles.kebab, open && styles.kebabOpen)}>
          <Icon name="dots" size={16} strokeWidth={2.2} />
        </button>
      )}
    >
      {children}
    </Popover>
  );
}

export const RowMenuLink = ({ href, icon, onClick, children }: { href: string; icon: IconName; onClick: () => void; children: ReactNode }) => (
  <Link href={href} role="menuitem" onClick={onClick} className={styles.menuItem}><Icon name={icon} size={14} />{children}</Link>
);

export function RowMenuButton({ icon, onClick, danger, disabled, hint, title, children }: { icon: IconName; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string; title?: string; children: ReactNode }) {
  return (
    <button type="button" role="menuitem" aria-disabled={disabled} title={title} onClick={() => !disabled && onClick()} className={cx(styles.menuItem, danger && styles.menuDanger)}>
      <Icon name={icon} size={14} />
      {children}
      {hint && <span className={styles.menuHint}>{hint}</span>}
    </button>
  );
}

export const RowMenuSeparator = () => <span className={styles.menuSeparator} role="separator" />;

/** Rows per page · "1–25 of 80 drives" · ‹ 1 / 4 ›. */
export function ListPager({ total, page, pageSize, pageSizes, onPage, onPageSize, one, many }: { total: number; page: number; pageSize: number; pageSizes: number[]; onPage: (p: number) => void; onPageSize: (n: number) => void; one: string; many: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = (page - 1) * pageSize;
  return (
    <footer className={styles.pager}>
      <label className={styles.perPage}>
        Rows per page
        <Select aria-label={`${many} per page`} value={String(pageSize)} onChange={(e) => onPageSize(Number(e.target.value))} className={styles.perPageSelect}>
          {pageSizes.map((n) => <option key={n} value={n}>{n}</option>)}
        </Select>
      </label>
      <span className={styles.range}>{total ? `${fmt.int(first + 1)}–${fmt.int(Math.min(first + pageSize, total))} of ${fmt.int(total)} ${total === 1 ? one : many}` : `0 ${many}`}</span>
      <span className={styles.pages}>
        <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)} className={styles.pageButton}><Icon name="chevLeft" size={14} /></button>
        <span className={styles.pageOf}>{page} / {pages}</span>
        <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => onPage(page + 1)} className={styles.pageButton}><Icon name="chevRight" size={14} /></button>
      </span>
    </footer>
  );
}
