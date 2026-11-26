'use client';

/**
 * Add / edit a company in one scrolling form: Company details (name, industry, about, website, logo — drag &
 * drop, browse or paste) → Contact details (contact persons; one is primary) → Address.
 * Saved as multipart — `payload` JSON + optional `logo`.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, CloseButton, ComboSelect, CreatedStamp, Field, Input, Textarea, useToast } from '@/components/ui';
import type { InputProps } from '@/components/ui/Input';
import { useDiscardGuard } from '@/components/ui/discard';
import { useOverlay } from '@/components/ui/overlay';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { emptyCompany, emptyContact, type Company, type CompanyContact, type CompanyDetail, type CompanyFields } from '@/lib/placementCompanies';
import type { Catalog } from '@/lib/placementHub';

const ABOUT_MAX = 3000;
const initialsOf = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const sizeOf = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** Company logo, or its initial on a coloured square. */
export function CompanyLogo({ name, url, size = 40, className }: { name: string; url?: string | null; size?: number; className?: string }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} className={cx('shrink-0 rounded-10 border border-line-soft bg-white object-contain', className)} style={{ width: size, height: size }} />
  ) : (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-10 bg-m-placement font-semibold text-white', className)} style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}>
      {name.trim().slice(0, 1).toUpperCase() || '?'}
    </span>
  );
}

function IconInput({ icon, className, ...rest }: InputProps & { icon: IconName }) {
  return (
    <div className="relative">
      <Icon name={icon} size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
      <Input {...rest} className={cx('pl-8', className)} />
    </div>
  );
}

/** One section of the form: numbered title, hint, optional action on the right. */
function Section({ no, title, hint, action, index, children }: { no: number; title: string; hint: string; action?: ReactNode; index: number; children: ReactNode }) {
  return (
    <section className="animate-up border-b border-line-soft py-6 first:pt-1 last:border-b-0" style={{ animationDelay: `${index * 60}ms`, animationFillMode: 'both' } as CSSProperties}>
      <div className="mb-4 flex items-start gap-3">
        <span className="mt-px inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-11 font-semibold text-white">{no}</span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="text-15 font-semibold tracking-[-.01em]">{title}</h3>
          <p className="text-125 text-ink-3">{hint}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function CompanyDrawer({ open, onClose, initial, onSaved }: { open: boolean; onClose: () => void; initial?: Company | null; onSaved?: (c: CompanyDetail) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const cat = useQuery({ queryKey: ['placement', 'catalog'], queryFn: () => api.get<Catalog>('/placement/catalog'), staleTime: Infinity });
  // Settings → Dynamic fields → Industries.
  const industries = useQuery({ queryKey: ['fields', 'options', 'industry'], queryFn: () => api.get<{ items: string[] }>('/fields/options', { kind: 'industry' }), enabled: open, staleTime: 30_000 });
  const [v, setV] = useState<CompanyFields>(emptyCompany());
  const [logo, setLogo] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [moreFor, setMoreFor] = useState<Record<string, boolean>>({});
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const baseline = useRef('');
  const focusNewContact = useRef(false);
  const titleId = useId();
  // ×, Cancel and Esc ask before throwing away typing (as every modal); a click outside never closes it.
  const { requestClose, panelProps } = useDiscardGuard(modalRef, open, onClose);
  useOverlay(modalRef, open, requestClose);

  useEffect(() => {
    if (!open) return;
    const base = emptyCompany();
    const next = initial
      ? {
          name: initial.name,
          about: initial.about,
          industries: [...initial.industries],
          website: initial.website,
          contacts: initial.contacts.length ? initial.contacts.map((c) => ({ ...c })) : base.contacts,
          addressLine: initial.addressLine,
          city: initial.city,
          state: initial.state,
          pincode: initial.pincode,
          country: initial.country,
        }
      : base;
    baseline.current = JSON.stringify(next);
    setV(next);
    setLogo(null);
    setPreview(null);
    setRemoveLogo(false);
    setErrs({});
    setMoreFor({});
  }, [open, initial]);
  useEffect(() => {
    if (!logo) return;
    const u = URL.createObjectURL(logo);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [logo]);
  const shownLogo = preview ?? (removeLogo ? null : initial?.logoUrl ?? null);
  // Pixel size of whatever logo is showing.
  useEffect(() => {
    setDims(null);
    if (!shownLogo) return;
    const img = new Image();
    img.onload = () => setDims({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = shownLogo;
  }, [shownLogo]);
  // A freshly added contact scrolls into view with its name field focused.
  useEffect(() => {
    if (!focusNewContact.current) return;
    focusNewContact.current = false;
    const cards = bodyRef.current?.querySelectorAll<HTMLElement>('[data-contact]');
    const last = cards?.[cards.length - 1];
    last?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    last?.querySelector('input')?.focus({ preventScroll: true });
  }, [v.contacts.length]);

  const set = (k: Exclude<keyof CompanyFields, 'contacts' | 'industries'>) => (e: { target: { value: string } }) => setV((cur) => ({ ...cur, [k]: e.target.value }));
  // Contact persons
  const setContact = (i: number, patch: Partial<CompanyContact>) => setV((cur) => ({ ...cur, contacts: cur.contacts.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));
  const addContact = () => {
    focusNewContact.current = true;
    setV((cur) => ({ ...cur, contacts: [...cur.contacts, emptyContact(false)] }));
  };
  const removeContact = (i: number) =>
    setV((cur) => {
      const left = cur.contacts.filter((_, j) => j !== i);
      return { ...cur, contacts: left.some((c) => c.isPrimary) ? left : left.map((c, j) => ({ ...c, isPrimary: j === 0 })) };
    });
  const makePrimary = (i: number) => setV((cur) => ({ ...cur, contacts: cur.contacts.map((c, j) => ({ ...c, isPrimary: j === i })) }));
  const emailOk = (x: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x.trim());
  const local = () => {
    const e: Record<string, string> = {};
    if (v.name.trim().length < 2) e.name = 'Add the company name';
    v.contacts.forEach((c, i) => {
      const at = `contacts.${i}`;
      if (c.name.trim().length < 2) e[`${at}.name`] = 'Add the contact person’s name';
      if (!c.primaryEmail.trim()) e[`${at}.primaryEmail`] = 'Add the primary email';
      else if (!emailOk(c.primaryEmail)) e[`${at}.primaryEmail`] = 'Enter a valid email';
      if (!c.primaryPhone.trim()) e[`${at}.primaryPhone`] = 'Add the primary phone number';
      if (c.secondaryEmail.trim() && !emailOk(c.secondaryEmail)) e[`${at}.secondaryEmail`] = 'Enter a valid email';
    });
    return e;
  };
  // The first problem scrolls into view and takes focus.
  const focusFirstInvalid = () =>
    requestAnimationFrame(() => {
      const el = bodyRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
    });
  const save = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify({ ...v, removeLogo }));
      if (logo) fd.append('logo', logo);
      return initial ? api.put<CompanyDetail>(`/placement/companies/${initial.id}`, fd) : api.upload<CompanyDetail>('/placement/companies', fd);
    },
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: ['placement', 'companies'] });
      void qc.invalidateQueries({ queryKey: ['placement', 'drives'] });
      void qc.invalidateQueries({ queryKey: ['placement', 'reports'] });
      toast({ message: initial ? `${r.name} updated` : `${r.name} added` });
      onSaved?.(r);
      onClose();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError) {
        setErrs(e.fieldErrors);
        focusFirstInvalid();
      }
      toast({ message: e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : e.message, tone: 'error' });
    },
  });
  const submit = () => {
    const e = local();
    setErrs(e);
    if (Object.keys(e).length) {
      focusFirstInvalid();
      return toast({ message: Object.values(e)[0]!, tone: 'error' });
    }
    save.mutate();
  };

  const rule = cat.data?.logo;
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (rule && f.size > rule.maxMB * 1024 * 1024) return toast({ message: `Logo: ${rule.label}`, tone: 'error' });
    if (!/^image\/(png|jpeg)$/.test(f.type)) return toast({ message: 'Logo: PNG or JPG only', tone: 'error' });
    setLogo(f);
    setRemoveLogo(false);
  };
  const clearLogo = () => (setLogo(null), setPreview(null), setRemoveLogo(!!initial?.logoUrl));
  const restoreLogo = () => (setLogo(null), setPreview(null), setRemoveLogo(false));
  // An image pasted anywhere in the form (Ctrl + V) becomes the logo; pasted text is left alone.
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
      if (!file) return;
      e.preventDefault();
      pick(file);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const dirty = !!logo || removeLogo || JSON.stringify(v) !== baseline.current;
  // Clicking outside never closes it — the modal nudges instead.
  const onBackdrop = () => {
    modalRef.current?.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' }],
      { duration: 320, easing: 'ease-out' },
    );
  };
  const hasErrors = Object.keys(errs).length > 0;

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-6 max-[820px]:p-0">
      <div className="fixed inset-0 animate-backdrop bg-[rgba(23,24,27,.36)] backdrop-blur-[2px]" onClick={onBackdrop} aria-hidden="true" />
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        {...panelProps}
        className="relative z-[61] flex h-[min(860px,calc(var(--app-h)-48px))] w-full max-w-[960px] animate-modal flex-col overflow-hidden rounded-14 bg-white shadow-pop max-[820px]:h-[var(--app-h)] max-[820px]:rounded-none"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-line px-6 py-4 max-[600px]:px-4">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-9 bg-[linear-gradient(180deg,#c46e35,#b5602a)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,.2),0_1px_2px_rgba(181,96,42,.25),0_6px_14px_-6px_rgba(181,96,42,.55)]" aria-hidden="true">
            <Icon name="building" size={15} strokeWidth={1.8} />
          </span>
          <div className="flex min-w-0 flex-1 flex-col leading-tight">
            <h2 id={titleId} className="truncate text-15 font-semibold tracking-[-.01em]">{initial ? `Edit ${initial.name}` : 'Add company'}</h2>
            <p className="truncate text-12 text-ink-3">{initial ? 'Changes show on every drive under this company.' : 'Add a company once — every recruitment drive is created under it.'}</p>
            {initial ? <CreatedStamp entity={{ type: 'placement_company', id: initial.id }} at={initial.createdAt} className="mt-1" /> : <CreatedStamp live className="mt-1" />}
          </div>
          <CloseButton onClick={() => void requestClose()} />
        </header>

        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto scroll-smooth px-8 py-5 max-[600px]:px-4">
          <div className="mx-auto max-w-[820px]">
            {/* 1 · Company details — name, industry, about, website, logo */}
            <Section no={1} index={0} title="Company details" hint="What students see on every drive under this company.">
              <div className="grid grid-cols-2 gap-x-4 gap-y-4 max-[600px]:grid-cols-1">
                <Field label="Company name" required error={errs.name}>
                  {(id, describedBy, invalid) => <Input id={id} data-autofocus value={v.name} onChange={set('name')} placeholder="Zoho Corporation" aria-describedby={describedBy} invalid={invalid} />}
                </Field>
                <Field label="Industry" error={errs.industries}>
                  {(id) => <ComboSelect id={id} multiple noun="industry" options={industries.data?.items ?? []} value={v.industries} onChange={(x) => setV((cur) => ({ ...cur, industries: x }))} placeholder="Select one or more" invalid={!!errs.industries} />}
                </Field>
                <Field
                  label={
                    <span className="flex items-baseline justify-between gap-2">
                      About company
                      <span className="num text-11 font-normal text-ink-4" aria-hidden="true">{v.about.length.toLocaleString('en-IN')} / {ABOUT_MAX.toLocaleString('en-IN')}</span>
                    </span>
                  }
                  error={errs.about}
                  className="col-span-2 max-[600px]:col-span-1"
                >
                  {(id, describedBy, invalid) => <Textarea id={id} value={v.about} onChange={set('about')} placeholder="What the company does, its products and teams, and why students should apply." maxLength={ABOUT_MAX} aria-describedby={describedBy} invalid={invalid} className="min-h-[120px] resize-y leading-relaxed" />}
                </Field>
                <Field label="Website" error={errs.website} className="col-span-2 max-[600px]:col-span-1">
                  {(id, describedBy, invalid) => <IconInput icon="globe" id={id} value={v.website} onChange={set('website')} placeholder="https://www.zoho.com" inputMode="url" aria-describedby={describedBy} invalid={invalid} />}
                </Field>

                {/* Logo: drop, browse or paste */}
                <div className="col-span-2 flex flex-col gap-1.5 max-[600px]:col-span-1">
                  <span className="text-125 font-medium text-[#2B2D31]">Logo</span>
                  <input ref={fileRef} type="file" accept={rule?.accept ?? '.png,.jpg,.jpeg'} className="hidden" onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))} />
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={shownLogo ? 'Replace logo: drop an image, browse, or paste' : 'Upload logo: drop an image, browse, or paste'}
                    onClick={(e) => !(e.target as HTMLElement).closest('[data-logo-action]') && fileRef.current?.click()}
                    onKeyDown={(e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), fileRef.current?.click())}
                    onDragOver={(e) => (e.preventDefault(), setDragging(true))}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(e) => (e.preventDefault(), setDragging(false), pick(e.dataTransfer.files[0]))}
                    className={cx(
                      'group relative flex cursor-pointer items-center gap-4 rounded-12 border-2 p-3 pr-4 transition-[border-color,background-color,box-shadow] duration-200 max-[600px]:flex-wrap',
                      dragging ? 'border-solid border-accent bg-accent-row shadow-focus-soft' : shownLogo ? 'border-solid border-line bg-white hover:border-card' : 'border-dashed border-control bg-subtle hover:border-accent/60 hover:bg-accent-sel',
                    )}
                  >
                    <span
                      className={cx(
                        'inline-flex h-[88px] w-[88px] shrink-0 items-center justify-center overflow-hidden rounded-10',
                        shownLogo ? 'border border-card bg-[conic-gradient(#f2f1ee_0_25%,#fff_0_50%,#f2f1ee_0_75%,#fff_0)] bg-[length:14px_14px]' : 'bg-white text-ink-3 shadow-[0_1px_2px_rgba(23,24,27,.08),0_0_0_1px_var(--color-card)]',
                      )}
                    >
                      {shownLogo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={shownLogo} alt="Logo preview" className="max-h-full max-w-full animate-fade object-contain p-2" />
                      ) : (
                        <Icon name="upload" size={20} className={cx('transition-transform duration-200 group-hover:-translate-y-0.5', dragging && 'scale-110 text-accent')} />
                      )}
                    </span>
                    {shownLogo ? (
                      <span className="flex min-w-0 flex-1 animate-fade flex-col gap-1">
                        <b className="truncate text-13 font-semibold" title={logo?.name}>{dragging ? 'Drop to replace the logo' : logo ? logo.name : 'Current logo'}</b>
                        <span className="text-12 text-ink-3">{[logo && sizeOf(logo.size), dims && `${dims.w} × ${dims.h} px`, logo && (logo.type === 'image/png' ? 'PNG' : 'JPG')].filter(Boolean).join(' · ') || 'Saved with the company'}</span>
                        {dims && Math.abs(dims.w - dims.h) / Math.max(dims.w, dims.h) > 0.25 && <span className="text-115 text-warn-ink">Not square, so it is fitted with space around it.</span>}
                        <span className="text-115 text-ink-4">Drop a new image, click to browse, or paste with Ctrl + V to replace it.</span>
                      </span>
                    ) : (
                      <span className="flex min-w-0 flex-1 flex-col gap-1">
                        <b className="text-13 font-semibold">{dragging ? 'Drop to use this logo' : 'Drag & drop the company logo'}</b>
                        <span className="text-12 text-ink-3">
                          or <span className="font-medium text-accent underline underline-offset-2">browse files</span> · paste with <kbd className="kbd">Ctrl</kbd> + <kbd className="kbd">V</kbd>
                        </span>
                        <span className="text-115 text-ink-4">
                          {rule?.label ?? 'PNG or JPG · max 1 MB'} · square images look best
                          {removeLogo && (
                            <button type="button" data-logo-action onClick={restoreLogo} className="ml-1.5 font-medium text-accent hover:underline">Undo remove</button>
                          )}
                        </span>
                      </span>
                    )}
                    {shownLogo && (
                      <span className="flex shrink-0 gap-1.5" data-logo-action>
                        <Button size="sm" icon="upload" onClick={() => fileRef.current?.click()}>Replace</Button>
                        <Button size="sm" variant="danger" icon="trash" onClick={clearLogo}>Remove</Button>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </Section>

            {/* 2 · Contact details */}
            <Section
              no={2}
              index={1}
              title={`Contact details · ${v.contacts.length}`}
              hint="Everyone the placement cell talks to. The primary contact shows on lists and drives."
              action={<Button size="sm" icon="plus" disabled={v.contacts.length >= 10} onClick={addContact}>Add contact</Button>}
            >
              <div className="flex flex-col gap-3">
                {v.contacts.map((c, i) => {
                  const at = `contacts.${i}`;
                  const showMore = moreFor[c.uid] || !!c.secondaryEmail || !!c.secondaryPhone || !!errs[`${at}.secondaryEmail`] || !!errs[`${at}.secondaryPhone`];
                  return (
                    <div key={c.uid} data-contact className={cx('animate-up rounded-12 border p-4 transition-colors duration-200', c.isPrimary ? 'border-accent-soft bg-accent-sel' : 'border-line bg-white')}>
                      <div className="mb-3.5 flex items-center gap-2.5">
                        <span className={cx('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-11 font-semibold transition-colors', c.isPrimary ? 'bg-accent text-white' : 'bg-shell text-ink-2')} aria-hidden="true">
                          {initialsOf(c.name) || i + 1}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col leading-tight">
                          <b className="truncate text-135 font-semibold">{c.name.trim() || `Contact person ${i + 1}`}</b>
                          <span className="truncate text-115 text-ink-3">{c.designation.trim() || (c.isPrimary ? 'Shown on lists and drives' : 'Additional contact')}</span>
                        </div>
                        {c.isPrimary ? (
                          <span className="inline-flex h-[22px] shrink-0 items-center gap-1 rounded-6 bg-accent-wash px-2 text-11 font-medium text-accent-ink">
                            <Icon name="check" size={11} strokeWidth={2.4} />
                            Primary
                          </span>
                        ) : (
                          <button type="button" onClick={() => makePrimary(i)} className="h-[22px] shrink-0 rounded-6 border border-control bg-white px-2 text-11 font-medium text-ink-2 transition-colors hover:border-accent hover:text-accent">
                            Make primary
                          </button>
                        )}
                        {v.contacts.length > 1 && (
                          <button type="button" onClick={() => removeContact(i)} aria-label={`Remove contact person ${i + 1}`} className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-6 text-ink-4 transition-colors hover:bg-danger-wash hover:text-danger">
                            <Icon name="trash" size={13} />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 max-[600px]:grid-cols-1">
                        <Field label="Name" required error={errs[`${at}.name`]}>
                          {(id, describedBy, invalid) => <Input id={id} value={c.name} onChange={(e) => setContact(i, { name: e.target.value })} placeholder="Priya Sharma" aria-describedby={describedBy} invalid={invalid} />}
                        </Field>
                        <Field label="Designation" error={errs[`${at}.designation`]}>
                          {(id) => <Input id={id} value={c.designation} onChange={(e) => setContact(i, { designation: e.target.value })} placeholder="HR Manager" />}
                        </Field>
                        <Field label="Email" required error={errs[`${at}.primaryEmail`]}>
                          {(id, describedBy, invalid) => <IconInput icon="mail" id={id} type="email" inputMode="email" value={c.primaryEmail} onChange={(e) => setContact(i, { primaryEmail: e.target.value })} placeholder="hr@company.com" aria-describedby={describedBy} invalid={invalid} />}
                        </Field>
                        <Field label="Mobile" required error={errs[`${at}.primaryPhone`]}>
                          {(id, describedBy, invalid) => <IconInput icon="phone" id={id} type="tel" inputMode="tel" value={c.primaryPhone} onChange={(e) => setContact(i, { primaryPhone: e.target.value })} placeholder="+91 98765 43210" aria-describedby={describedBy} invalid={invalid} />}
                        </Field>
                        {showMore && (
                          <>
                            <Field label="Secondary email" error={errs[`${at}.secondaryEmail`]} className="animate-fade">
                              {(id, describedBy, invalid) => <IconInput icon="mail" id={id} type="email" inputMode="email" value={c.secondaryEmail} onChange={(e) => setContact(i, { secondaryEmail: e.target.value })} placeholder="campus@company.com" aria-describedby={describedBy} invalid={invalid} />}
                            </Field>
                            <Field label="Secondary mobile" error={errs[`${at}.secondaryPhone`]} className="animate-fade">
                              {(id) => <IconInput icon="phone" id={id} type="tel" inputMode="tel" value={c.secondaryPhone} onChange={(e) => setContact(i, { secondaryPhone: e.target.value })} placeholder="+91 44 2345 6789" />}
                            </Field>
                          </>
                        )}
                      </div>
                      {!showMore && (
                        <button type="button" onClick={() => setMoreFor((m) => ({ ...m, [c.uid]: true }))} className="mt-3 inline-flex items-center gap-1.5 rounded-6 text-12 font-medium text-accent hover:underline">
                          <Icon name="plus" size={12} />
                          Secondary email & mobile
                        </button>
                      )}
                    </div>
                  );
                })}
                {errs.contacts && <span className="text-12 text-danger">{errs.contacts}</span>}
              </div>
            </Section>

            {/* 3 · Address */}
            <Section no={3} index={2} title="Address" hint="Optional: where the company is based.">
              <div className="grid grid-cols-6 gap-x-4 gap-y-4 max-[600px]:grid-cols-2">
                <Field label="Street address" error={errs.addressLine} className="col-span-6 max-[600px]:col-span-2">
                  {(id) => <IconInput icon="pin" id={id} value={v.addressLine} onChange={set('addressLine')} placeholder="Building, street, area" maxLength={300} />}
                </Field>
                <Field label="City" error={errs.city} className="col-span-2 max-[600px]:col-span-1">
                  {(id) => <Input id={id} value={v.city} onChange={set('city')} placeholder="Chennai" />}
                </Field>
                <Field label="State" error={errs.state} className="col-span-2 max-[600px]:col-span-1">
                  {(id) => <Input id={id} value={v.state} onChange={set('state')} placeholder="Tamil Nadu" />}
                </Field>
                <Field label="PIN code" error={errs.pincode}>
                  {(id) => <Input id={id} value={v.pincode} onChange={set('pincode')} placeholder="600001" inputMode="numeric" />}
                </Field>
                <Field label="Country" error={errs.country}>
                  {(id) => <Input id={id} value={v.country} onChange={set('country')} placeholder="India" />}
                </Field>
              </div>
            </Section>
          </div>
        </div>

        <footer className="flex shrink-0 items-center gap-2 border-t border-line bg-subtle px-6 py-3 max-[600px]:px-3">
          {hasErrors ? (
            <span className="flex min-w-0 items-center gap-1.5 text-12 text-danger max-[600px]:hidden" role="alert">
              <Icon name="warn" size={13} /> Fix the highlighted fields
            </span>
          ) : (
            <span className="text-12 text-ink-3 max-[600px]:hidden">
              <span className="text-danger">*</span> Required
            </span>
          )}
          <span className="flex-1 max-[600px]:hidden" />
          <Button variant="ghost" onClick={onClose} className="max-[600px]:flex-1">Cancel</Button>
          <Button variant="primary" icon={initial ? 'check' : 'plus'} loading={save.isPending} onClick={submit} className={cx('max-[600px]:flex-1', initial && dirty && 'save-due')}>
            {initial ? 'Save changes' : 'Add company'}
          </Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
