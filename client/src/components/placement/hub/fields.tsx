'use client';

/**
 * Building blocks for the student's placement registration form (DocBadge and Row are shared with the staff review).
 * When `disabled` (submitted, or the registration window is closed) every control shows its value as plain text instead
 * of a greyed-out input. `path` puts a data-path anchor on the control so the side panel can jump to it.
 */
import { useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Field, Input, Segmented, Select, Spinner, Status, Textarea } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { DOC_LABEL, DOC_TONE, fileSize, type Doc } from '@/lib/placementHub';
import styles from './register.module.css';

/**
 * A group inside a section card: a plain sub-heading (title, an optional quiet note, controls on the right), then its
 * fields. `off` shows the heading alone (switched off, or nothing added). `flush` puts the children (repeatable items)
 * straight under the heading; `after` adds content below the fields (a degree's semester table).
 */
export function Block({ title, meta, right, anchor, off, flush, after, children }: { title: ReactNode; meta?: ReactNode; right?: ReactNode; anchor?: string; off?: boolean; flush?: boolean; after?: ReactNode; children?: ReactNode }) {
  const body = !off && children != null && children !== false && !(Array.isArray(children) && children.length === 0);
  const more = body || (!off && after != null);
  return (
    <div className={cx(styles.group, more && styles.groupOpen)} data-path={anchor}>
      <div className={styles.groupHead}>
        <span className={cx(styles.groupTitle, off && styles.groupTitleOff)}>
          <h3>{title}</h3>
          {meta && <span title={typeof meta === 'string' ? meta : undefined}>{meta}</span>}
        </span>
        {right && <span className={styles.groupRight}>{right}</span>}
      </div>
      {body && (flush ? children : <div className={styles.groupBody}>{children}</div>)}
      {!off && after}
    </div>
  );
}

/** "+ Add …" beside a group's heading. */
export function HeadAdd({ onClick, children, disabled }: { onClick: () => void; children: ReactNode; disabled?: boolean }) {
  if (disabled) return null;
  return (
    <button type="button" onClick={onClick} className={styles.headAdd}>
      <Icon name="plus" size={12} />
      {children}
    </button>
  );
}

/** One repeatable record (an internship, a certification…) with Clear and Remove. */
export function Entry({ no, title, sub, onClear, onRemove, disabled, anchor, children }: { no: number; title: ReactNode; sub?: ReactNode; onClear?: () => void; onRemove?: () => void; disabled?: boolean; anchor?: string; children: ReactNode }) {
  return (
    <div className={styles.entry} data-path={anchor}>
      <div className={styles.entryHead}>
        <span className={styles.entryNo}>{no}</span>
        <b className={styles.entryTitle}>
          {title}
          {sub && <small> · {sub}</small>}
        </b>
        {!disabled && (onClear || onRemove) && (
          <span className={styles.entryActions}>
            {onClear && (
              <button type="button" onClick={onClear} className={styles.textBtn} title="Empty every field of this entry">
                Clear
              </button>
            )}
            {onRemove && (
              <button type="button" onClick={onRemove} className={cx(styles.iconBtn, styles.iconDanger)} title="Remove this entry" aria-label={`Remove ${typeof title === 'string' ? title : 'entry'}`}>
                <Icon name="trash" size={13} />
              </button>
            )}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

export function AddButton({ onClick, children, disabled }: { onClick: () => void; children: ReactNode; disabled?: boolean }) {
  if (disabled) return null;
  return (
    <button type="button" onClick={onClick} className={styles.add}>
      <Icon name="plus" size={13} />
      {children}
    </button>
  );
}

/** Fields side by side; collapses to fewer columns on narrow screens. */
export const Grid = ({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 | 4 }) => <div className={cols === 4 ? styles.g4 : cols === 3 ? styles.g3 : styles.g2}>{children}</div>;
export const span2 = styles.span2;
export const full = styles.full;

/** Label over a plain value — what every control shows when the registration can't be edited. */
export function ReadValue({ label, value, mono, multiline, path, className, children }: { label: ReactNode; value?: string; mono?: boolean; multiline?: boolean; path?: string; className?: string; children?: ReactNode }) {
  const empty = children == null && !value?.trim();
  return (
    <div data-path={path} className={cx(styles.read, className)}>
      <span className={styles.readLabel}>{label}</span>
      <span className={cx(styles.readValue, mono && !empty && styles.mono, multiline && styles.pre, empty && styles.readEmpty)}>{empty ? 'Not provided' : (children ?? value)}</span>
    </div>
  );
}

type TextProps = {
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  /** Anchor for "jump to this field". */
  path?: string;
  error?: string;
  required?: boolean;
  help?: ReactNode;
  placeholder?: string;
  type?: string;
  mono?: boolean;
  inputMode?: 'text' | 'numeric' | 'decimal' | 'email' | 'url';
  disabled?: boolean;
  multiline?: boolean;
  rows?: number;
  className?: string;
  maxLength?: number;
};

export function TextIn({ label, value, onChange, path, error, required, help, placeholder, type = 'text', mono, inputMode, disabled, multiline, rows, className, maxLength }: TextProps) {
  if (disabled) return <ReadValue label={label} value={type === 'date' && value ? fmt.date(value) : value} mono={mono} multiline={multiline} path={path} className={className} />;
  return (
    <div data-path={path} className={className}>
      <Field label={label} required={required} help={help} error={error}>
        {(id, describedBy, invalid) =>
          multiline ? (
            <Textarea id={id} aria-describedby={describedBy} invalid={invalid} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} rows={rows} className="min-h-[72px]! resize-y" />
          ) : (
            <Input id={id} aria-describedby={describedBy} invalid={invalid} type={type} mono={mono} inputMode={inputMode} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} />
          )
        }
      </Field>
    </div>
  );
}

export function SelectIn({ label, value, onChange, options, path, error, disabled, placeholder = 'Select', help, className }: { label: ReactNode; value: string; onChange: (v: string) => void; options: readonly string[]; path?: string; error?: string; disabled?: boolean; placeholder?: string; help?: ReactNode; className?: string }) {
  if (disabled) return <ReadValue label={label} value={value} path={path} className={className} />;
  return (
    <div data-path={path} className={className}>
      <Field label={label} error={error} help={help}>
        {(id, describedBy, invalid) => (
          <Select id={id} aria-describedby={describedBy} invalid={invalid} value={value} onChange={(e) => onChange(e.target.value)}>
            <option value="">{placeholder}</option>
            {options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
            {value && !options.includes(value) && <option value={value}>{value}</option>}
          </Select>
        )}
      </Field>
    </div>
  );
}

/** A two-way choice (Yes / No, Single / Group) as a small segmented control. */
export function Choice<T extends string>({ label, value, options, onChange, disabled, className }: { label: string; value: T | ''; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; disabled?: boolean; className?: string }) {
  if (disabled) return <ReadValue label={label} value={options.find((o) => o.value === value)?.label ?? ''} className={className} />;
  return (
    <div className={cx(styles.stack, className)}>
      <span className={styles.fieldLabel}>{label}</span>
      <Segmented<T> label={label} size="sm" value={value || null} onChange={onChange} options={options} className="self-start" />
    </div>
  );
}

export function YesNo({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <Choice<'yes' | 'no'> label={label} value={value ? 'yes' : 'no'} onChange={(v) => onChange(v === 'yes')} disabled={disabled} options={[{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }]} />;
}

/** Type and press Enter (or a comma) to add; Backspace removes the last one. */
export function TagInput({ label, value, onChange, placeholder = 'Type and press Enter', suggestions, disabled, help, path, className }: { label: ReactNode; value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: readonly string[]; disabled?: boolean; help?: ReactNode; path?: string; className?: string }) {
  const [text, setText] = useState('');
  const listId = useRef(`tags-${Math.random().toString(36).slice(2, 8)}`).current;
  if (disabled) {
    return (
      <ReadValue label={label} path={path} className={className}>
        {value.length ? (
          <span className={styles.tagList}>
            {value.map((t) => (
              <span key={t} className={cx(styles.tag, styles.tagRead)}>
                {t}
              </span>
            ))}
          </span>
        ) : undefined}
      </ReadValue>
    );
  }
  const add = (raw: string) => {
    const v = raw.trim().replace(/,$/, '').trim();
    if (!v || value.some((x) => x.toLowerCase() === v.toLowerCase()) || value.length >= 40) return setText('');
    onChange([...value, v.slice(0, 60)]);
    setText('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      add(text);
    } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
  };
  return (
    <div data-path={path} className={className}>
      <Field label={label} help={help}>
        {(id) => (
          <div className={styles.tags}>
            {value.map((t) => (
              <span key={t} className={styles.tag}>
                {t}
                <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))}>
                  <Icon name="x" size={10} />
                </button>
              </span>
            ))}
            <input id={id} list={suggestions ? listId : undefined} value={text} onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value) : setText(e.target.value))} onKeyDown={onKey} onBlur={() => text && add(text)} placeholder={value.length ? '' : placeholder} />
            {suggestions && (
              <datalist id={listId}>
                {suggestions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            )}
          </div>
        )}
      </Field>
    </div>
  );
}

/** Choose any — toggle chips (Soft skills); picked ones turn teal. */
export function ChipSet({ label, options, value, onChange, disabled, path, className }: { label: ReactNode; options: readonly string[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean; path?: string; className?: string }) {
  if (disabled) {
    return (
      <ReadValue label={label} path={path} className={className}>
        {value.length ? (
          <span className={styles.tagList}>
            {value.map((t) => (
              <span key={t} className={cx(styles.tag, styles.tagRead)}>
                {t}
              </span>
            ))}
          </span>
        ) : undefined}
      </ReadValue>
    );
  }
  return (
    <div data-path={path} className={cx(styles.stack, className)}>
      <span className={styles.fieldLabel}>
        {label}
        <small> · choose any</small>
      </span>
      <div className={styles.chips}>
        {options.map((o) => {
          const on = value.includes(o);
          return (
            <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])} className={cx(styles.chip, on && styles.chipOn)}>
              {on && <Icon name="check" size={11} strokeWidth={3} />}
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DocBadge({ doc }: { doc: Doc }) {
  return <Status tone={DOC_TONE[doc.status]}>{DOC_LABEL[doc.status]}</Status>;
}

const kindOf = (d: Doc) => (d.contentType === 'application/pdf' ? 'PDF' : d.contentType === 'image/png' ? 'PNG' : 'JPG');
const STATUS_TEXT: Record<Doc['status'], { cls: string; dot: string }> = {
  PENDING: { cls: styles.metaWarn!, dot: 'var(--color-warn)' },
  APPROVED: { cls: styles.metaOk!, dot: 'var(--color-ok)' },
  REJECTED: { cls: styles.metaBad!, dot: 'var(--color-danger)' },
};

/**
 * One document: drop a file on it, click to browse, or focus it and paste. Shows the uploaded file (view · replace ·
 * remove) with its review state; read-only shows the file or "Not uploaded". `sm` fits a table row, `lg` is the resume.
 */
export function FileSlot({ label, action = 'Upload', doc, accept, hint, onUpload, onRemove, onView, disabled, busy, size = 'md', path, className }: { label?: ReactNode; action?: string; doc?: Doc; accept: string; hint: string; onUpload?: (f: File) => void; onRemove?: () => void; onView: (d: Doc) => void; disabled?: boolean; busy?: boolean; size?: 'sm' | 'md' | 'lg'; path?: string; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const pick = () => input.current?.click();
  const take = (f: File | null | undefined) => f && onUpload?.(f);
  const dnd = disabled
    ? {}
    : {
        onDragOver: (e: DragEvent) => {
          e.preventDefault();
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: DragEvent) => {
          e.preventDefault();
          setOver(false);
          take(e.dataTransfer.files?.[0]);
        },
        onPaste: (e: ClipboardEvent) => {
          const f = e.clipboardData.files?.[0];
          if (f) {
            e.preventDefault();
            take(f);
          }
        },
      };
  const st = doc ? STATUS_TEXT[doc.status] : null;
  const body = doc ? (
    <div className={cx(styles.file, size === 'sm' && styles.fileSm, size === 'lg' && styles.fileLg, doc.status === 'REJECTED' && styles.fileRejected, over && styles.fileOver)} {...dnd} title={size === 'sm' ? `${doc.name} · ${DOC_LABEL[doc.status]}` : undefined}>
      <span className={cx(styles.tile, kindOf(doc) === 'PDF' ? styles.tilePdf : styles.tileImg)}>{kindOf(doc)}</span>
      <span className={styles.fileText}>
        <button type="button" onClick={() => onView(doc)} className={styles.fileName} title={`View ${doc.name}`}>
          {doc.name}
        </button>
        {size !== 'sm' && (
          <span className={styles.fileMeta}>
            <span className={st!.cls}>{DOC_LABEL[doc.status]}</span> · {fileSize(doc.size)}
            {size === 'lg' && ` · uploaded ${fmt.day(doc.uploadedAt)}`}
          </span>
        )}
      </span>
      {size === 'sm' && <span className={styles.fileDot} style={{ background: st!.dot }} aria-label={DOC_LABEL[doc.status]} />}
      {!disabled && (
        <>
          <button type="button" onClick={pick} disabled={busy} className={styles.iconBtn} title="Replace with another file" aria-label="Replace file">
            {busy ? <Spinner size={12} /> : <Icon name="upload" size={13} />}
          </button>
          {onRemove && (
            <button type="button" onClick={onRemove} className={cx(styles.iconBtn, styles.iconDanger)} title="Remove this file" aria-label="Remove file">
              <Icon name="trash" size={13} />
            </button>
          )}
        </>
      )}
    </div>
  ) : disabled ? (
    <span className={styles.fileNone}>Not uploaded</span>
  ) : (
    <button type="button" onClick={pick} disabled={busy} {...dnd} className={cx(styles.drop, size === 'sm' && styles.dropSm, size === 'lg' && styles.dropLg, over && styles.dropOver)} title={`${action} — drop a file here, browse, or paste · ${hint}`}>
      {busy ? <Spinner size={14} /> : <Icon name="upload" size={size === 'lg' ? 18 : 14} />}
      {size === 'lg' ? (
        <span className={styles.dropText}>
          <b>{busy ? 'Uploading…' : action}</b>
          <span className={styles.dropSub}>Drop the file here, browse, or paste it · {hint}</span>
        </span>
      ) : (
        <>
          <b>{busy ? 'Uploading…' : action}</b>
          {size === 'md' && !busy && <span className={styles.dropHint}>{hint}</span>}
        </>
      )}
    </button>
  );
  return (
    <div data-path={path} className={cx(label != null ? styles.stack : undefined, className)}>
      {label != null && <span className={disabled ? styles.readLabel : styles.fieldLabel}>{label}</span>}
      {body}
      {doc?.status === 'REJECTED' && doc.remarks && <p className={styles.remark}>Rejected: {doc.remarks}</p>}
      {!disabled && (
        <input
          ref={input}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            take(f);
          }}
        />
      )}
    </div>
  );
}

/** Read-only label/value row (staff review summary). */
export function Row({ k, children, kw = 180 }: { k: ReactNode; children: ReactNode; kw?: number }) {
  const empty = children == null || children === '' || (Array.isArray(children) && !children.length);
  return (
    <div className="grid gap-3 border-b border-line-soft py-2 text-135 last:border-b-0 max-[560px]:grid-cols-1 max-[560px]:gap-0.5" style={{ gridTemplateColumns: `${kw}px 1fr` }}>
      <span className="text-ink-3">{k}</span>
      <span className={cx('min-w-0 break-words', empty && 'text-ink-5')}>{empty ? 'Not provided' : children}</span>
    </div>
  );
}
