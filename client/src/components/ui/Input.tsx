'use client';

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';

const control =
  'h-9 w-full rounded-7 border border-control bg-white px-2.5 text-135 text-ink transition-[border-color,box-shadow] duration-100 placeholder:text-ink-4 focus:border-accent focus:shadow-focus-soft focus:outline-none disabled:bg-subtle disabled:text-ink-3';

type FieldProps = {
  label?: ReactNode;
  required?: boolean;
  optional?: boolean;
  help?: ReactNode;
  error?: string | null;
  success?: ReactNode;
  className?: string;
  children: (id: string, describedBy: string | undefined, invalid: boolean) => ReactNode;
};

/** Label + control + help/error. Errors replace help and turn the border red. */
export function Field({ label, required, optional, help, error, success, className, children }: FieldProps) {
  const id = useId();
  const msgId = `${id}-msg`;
  const hasMsg = !!(error || success || help);
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={id} className="text-125 font-medium text-[#2B2D31]">
          {label}
          {required && <span className="text-danger"> *</span>}
          {optional && <span className="font-normal text-ink-3"> · optional</span>}
        </label>
      )}
      {children(id, hasMsg ? msgId : undefined, !!error)}
      {error ? (
        <span id={msgId} className="text-12 text-danger" role="alert">
          {error}
        </span>
      ) : success ? (
        <span id={msgId} className="flex items-center gap-1.5 text-12 text-ok">
          <Icon name="check" size={13} />
          {success}
        </span>
      ) : help ? (
        <span id={msgId} className="text-12 text-ink-3">
          {help}
        </span>
      ) : null}
    </div>
  );
}

export type InputProps = InputHTMLAttributes<HTMLInputElement> & { mono?: boolean; invalid?: boolean; valid?: boolean };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, mono, invalid, valid, ...rest }, ref) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cx(control, mono && 'font-mono text-13', invalid && 'border-danger! focus:shadow-[0_0_0_3px_rgba(180,35,24,.14)]!', valid && 'border-accent', className)}
      {...rest}
    />
  );
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean }>(function Textarea({ className, invalid, ...rest }, ref) {
  return <textarea ref={ref} aria-invalid={invalid || undefined} className={cx(control, 'h-auto min-h-[84px] py-2 leading-normal', invalid && 'border-danger!', className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean; mono?: boolean }>(function Select(
  { className, invalid, mono, children, ...rest },
  ref,
) {
  return (
    <div className={cx('relative', className)}>
      <select ref={ref} aria-invalid={invalid || undefined} className={cx(control, 'appearance-none pr-8', mono && 'font-mono text-13', invalid && 'border-danger!')} {...rest}>
        {children}
      </select>
      <Icon name="chevDown" size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
    </div>
  );
});

/** Search box used in toolbars (28px). */
export function SearchInput({ value, onChange, placeholder, label, className, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; label: string; className?: string; autoFocus?: boolean }) {
  return (
    <label className={cx('flex h-7 items-center gap-2 rounded-7 border border-control px-2.5 text-ink-4 focus-within:border-accent focus-within:shadow-focus-soft', className)}>
      <Icon name="search" size={14} />
      <input
        data-dirty-ignore
        aria-label={label}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full border-none bg-transparent text-13 text-ink outline-none placeholder:text-ink-4 focus-visible:shadow-none"
      />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange('')} className="text-ink-4 hover:text-ink">
          <Icon name="x" size={12} />
        </button>
      )}
    </label>
  );
}

/** +91 prefixed mobile input. */
export const PrefixedInput = forwardRef<HTMLInputElement, InputProps & { prefix: string }>(function PrefixedInput({ prefix, className, invalid, ...rest }, ref) {
  return (
    <div className={cx('flex max-w-[320px] overflow-hidden rounded-7 border border-control focus-within:border-accent focus-within:shadow-focus-soft', invalid && 'border-danger', className)}>
      <span className="flex items-center border-r border-control bg-subtle px-2.5 font-mono text-13">{prefix}</span>
      <input ref={ref} className="h-[34px] w-full border-none px-2.5 font-mono text-13 outline-none" {...rest} />
    </div>
  );
});
