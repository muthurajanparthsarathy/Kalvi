'use client';

/**
 * Overview tile used across Placement lists: colour icon, label over a counted-up number, and a ring showing the
 * share the number stands for. Pass `onClick` to make it a filter toggle (`active` marks it on).
 */
import { Skeleton } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { useCountUp } from '@/lib/useCountUp';
import styles from './StatTile.module.css';

export type StatTone = 'orange' | 'indigo' | 'cyan' | 'teal' | 'green' | 'slate';
const RING = 2 * Math.PI * 14;

export function StatTile({
  label,
  tone,
  icon,
  value,
  ratio,
  ratioLabel,
  index = 0,
  onClick,
  active,
  meta,
  title,
}: {
  label: string;
  tone: StatTone;
  icon: IconName;
  value?: number;
  ratio?: number;
  ratioLabel?: string;
  index?: number;
  onClick?: () => void;
  active?: boolean;
  /** A short note beside the number, e.g. "153 approved". */
  meta?: string;
  /** Tooltip for the whole tile. */
  title?: string;
}) {
  const shown = useCountUp(value);
  const pct = useCountUp(ratio === undefined ? undefined : Math.round(ratio * 100), 900);
  const body = (
    <>
      <span className={styles.icon} aria-hidden="true"><Icon name={icon} size={15} strokeWidth={1.8} /></span>
      <span className={styles.text}>
        <span className={styles.label}>{label}</span>
        {value === undefined ? (
          <Skeleton w={30} h={18} className={styles.skeleton} />
        ) : (
          <span className={styles.valueRow}>
            <b className={cx(styles.value, 'num')}>{fmt.int(shown)}</b>
            {meta && <small className={styles.meta} title={meta}>{meta}</small>}
          </span>
        )}
      </span>
      {ratio !== undefined && (
        <span className={styles.ring} title={ratioLabel} role="img" aria-label={ratioLabel}>
          <svg viewBox="0 0 34 34" aria-hidden="true">
            <circle cx="17" cy="17" r="14" className={styles.track} />
            <circle cx="17" cy="17" r="14" className={styles.fill} strokeDasharray={`${(pct / 100) * RING} ${RING}`} />
          </svg>
          <span className="num">{Math.round(pct)}%</span>
        </span>
      )}
    </>
  );
  const className = cx(styles.tile, styles[tone], onClick && styles.clickable, active && styles.active);
  const style = { animationDelay: `${60 + index * 70}ms` };
  return onClick ? (
    <button type="button" aria-pressed={!!active} onClick={onClick} className={className} style={style} title={title}>
      {body}
    </button>
  ) : (
    <div className={className} style={style} title={title}>
      {body}
    </div>
  );
}

/** Four (or more) tiles across the full width. */
export function StatTiles({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={cx(styles.row, className)} aria-label={label}>
      {children}
    </section>
  );
}
