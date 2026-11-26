'use client';

import Link from 'next/link';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';

export type ButtonVariant = 'default' | 'primary' | 'ghost' | 'danger' | 'link';
export type ButtonSize = 'md' | 'sm' | 'icon' | 'lg';

const base =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-7 border font-medium transition-[background,border-color,color] duration-100 cursor-pointer select-none disabled:cursor-not-allowed disabled:opacity-45 focus-visible:shadow-focus';
const variants: Record<ButtonVariant, string> = {
  default: 'bg-white border-control text-ink hover:bg-hover hover:border-control-hover',
  primary: 'bg-ink border-ink text-white hover:bg-ink-hover hover:border-ink-hover',
  ghost: 'bg-transparent border-transparent text-ink hover:bg-shell',
  danger: 'bg-white border-control text-danger hover:bg-danger-wash hover:border-danger/40',
  link: 'bg-transparent border-transparent text-accent hover:underline px-0! h-auto!',
};
const sizes: Record<ButtonSize, string> = {
  md: 'h-8 px-3 text-13',
  sm: 'h-7 px-2.5 text-125',
  lg: 'h-10 px-4 text-14 rounded-9',
  icon: 'h-7 w-7 p-0 text-13',
};

type Common = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  children?: ReactNode;
  className?: string;
};

export type ButtonProps = Common & ButtonHTMLAttributes<HTMLButtonElement>;

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size = 'md', icon, iconRight, loading, children, className, disabled, type = 'button', ...rest },
  ref,
) {
  const iconSize = size === 'sm' || size === 'icon' ? 14 : 14;
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={cx(base, variants[variant], sizes[size], className)} {...rest}>
      {loading ? <Spinner /> : icon ? <Icon name={icon} size={iconSize} /> : null}
      {children}
      {iconRight && <Icon name={iconRight} size={12} />}
    </button>
  );
});

export function ButtonLink({ href, variant = 'default', size = 'md', icon, iconRight, children, className, ...rest }: Common & { href: string } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  return (
    <Link href={href} className={cx(base, variants[variant], sizes[size], className)} {...rest}>
      {icon && <Icon name={icon} size={14} />}
      {children}
      {iconRight && <Icon name={iconRight} size={12} />}
    </Link>
  );
}

export function Spinner({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={cx('animate-spin', className)} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
