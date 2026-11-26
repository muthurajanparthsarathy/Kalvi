import { CompanyLogo } from '@/components/placement/companies/CompanyDrawer';
import { cx } from '@/lib/format';
import type { Company } from '@/lib/placementCompanies';
import styles from './companies.module.css';

const tones = ['stone', 'sage', 'slate', 'clay'] as const;

/** Company logo, or its initials on a soft tone picked from the name (stable per company). */
export function CompanyAvatar({ company, size = 32 }: { company: Pick<Company, 'name' | 'logoUrl'>; size?: number }) {
  if (company.logoUrl) return <CompanyLogo name={company.name} url={company.logoUrl} size={size} className={styles.logo} />;
  const initials = company.name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  const hash = Array.from(company.name).reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  return (
    <span aria-hidden="true" className={cx(styles.avatar, styles[tones[hash % tones.length]!])} style={size === 32 ? undefined : { width: size, height: size, fontSize: Math.round(size * 0.36) }}>
      {initials}
    </span>
  );
}
