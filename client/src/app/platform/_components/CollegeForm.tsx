'use client';

/**
 * College details — the fields of Step 1 of "New college" and of "Edit details" on the Colleges page, in one place:
 *   College     — name, short name, code, workspace address
 *   Institution — autonomous / affiliated / university, the university, the stream
 *   Location    — city, state, email domain, users
 */
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import { ComboSelect, Field, Input, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { COLLEGE_TYPES, INDIAN_STATES, INSTITUTION_KINDS, UNIVERSITIES, type InstitutionKind } from '@/lib/platform';

export const collegeSchema = z
  .object({
    name: z.string().trim().min(3, 'Enter the full college name').max(120),
    shortName: z.string().trim().min(2, 'Enter a short name').max(60),
    code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,8}$/, '2–8 letters or digits'),
    slug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, '3–40 lowercase letters, digits or dashes'),
    institution: z.enum(INSTITUTION_KINDS, { message: 'Pick one' }).nullable(),
    affiliation: z.string().trim().max(120),
    type: z.enum(COLLEGE_TYPES),
    city: z.string().trim().min(2, 'Enter the city').max(60),
    // Required: the place of supply on its invoices, and whether GST is CGST + SGST or IGST.
    state: z.string().trim().min(2, 'Pick the state').max(60),
    students: z.coerce.number({ message: 'Enter a number' }).int().min(50, 'At least 50 users').max(200000),
    emailDomain: z.union([z.literal(''), z.string().trim().toLowerCase().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Like meridian.edu.in')]),
  })
  .superRefine((v, ctx) => {
    if (!v.institution) ctx.addIssue({ code: 'custom', path: ['institution'], message: 'Pick autonomous, affiliated or university' });
    else if (v.institution !== 'UNIVERSITY' && !v.affiliation) ctx.addIssue({ code: 'custom', path: ['affiliation'], message: 'Pick the university' });
  });
export type CollegeFormValues = z.input<typeof collegeSchema>;
export type CollegeBody = z.output<typeof collegeSchema>;

export const emptyCollege: CollegeFormValues = { name: '', shortName: '', code: '', slug: '', institution: null, affiliation: '', type: 'Engineering', city: '', state: 'Tamil Nadu', students: '' as unknown as number, emailDomain: '' };

export function useCollegeForm(defaults?: Partial<CollegeFormValues> | null) {
  return useForm<CollegeFormValues>({ resolver: zodResolver(collegeSchema), defaultValues: { ...emptyCollege, ...(defaults ?? {}) } });
}

function useDebounced<T>(v: T, ms = 350) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

const initialsCode = (name: string) =>
  name
    .replace(/[^A-Za-z ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !/^(of|and|the|for)$/i.test(w))
    .map((w) => w[0]!.toUpperCase())
    .join('')
    .slice(0, 6);

const KIND_CARDS: Array<{ k: InstitutionKind; title: string; icon: string }> = [
  { k: 'AUTONOMOUS', title: 'Autonomous', icon: 'M12 3l8 4v5c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V7l8-4z' },
  { k: 'AFFILIATED', title: 'Affiliated', icon: 'M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1' },
  { k: 'UNIVERSITY', title: 'University', icon: 'M3 10l9-6 9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18' },
];

export function Section({ n, title, children }: { n?: number; title: string; children: ReactNode }) {
  return (
    <section className="rounded-16 border border-hairline bg-white">
      <header className="flex items-center gap-3 border-b border-line-soft px-6 py-4">
        {n != null && <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-wash text-12 font-semibold text-accent-ink">{n}</span>}
        <h2 className="text-15 font-semibold">{title}</h2>
      </header>
      <div className="grid grid-cols-2 gap-x-5 gap-y-4 p-6 max-[700px]:grid-cols-1">{children}</div>
    </section>
  );
}

/**
 * The fields. `autoFill` fills short name, code and address from the name until they are typed in (new colleges);
 * `locked` keeps code and address read-only (activated colleges); `excludeId` skips this college in the "taken" check.
 */
export function CollegeFields({ form, autoFill, locked, excludeId, autoFocus }: { form: UseFormReturn<CollegeFormValues>; autoFill?: boolean; locked?: boolean; excludeId?: string; autoFocus?: boolean }) {
  const touched = useRef({ shortName: !autoFill, code: !autoFill, slug: !autoFill });
  const name = form.watch('name');
  // Read during render so the form tells us when it has been submitted (and its errors are showing).
  const submitted = form.formState.isSubmitted;
  useEffect(() => {
    if (!name || !autoFill) return;
    const short = name.replace(/\s+(of|for)\s+.*$/i, '').split(/\s+/).slice(0, 2).join(' ');
    // After a submit, a filled-in field is checked again, so its old "Enter a short name" doesn't linger.
    const opts = { shouldValidate: submitted };
    if (!touched.current.shortName) form.setValue('shortName', short, opts);
    if (!touched.current.code) form.setValue('code', initialsCode(name), opts);
    if (!touched.current.slug) form.setValue('slug', short.split(/\s+/)[0]!.toLowerCase().replace(/[^a-z0-9]/g, ''), opts);
  }, [name, form, autoFill, submitted]);

  const code = useDebounced(form.watch('code'));
  const slug = useDebounced(form.watch('slug'));
  const avail = useQuery({
    queryKey: ['platform', 'availability', code, slug, excludeId],
    queryFn: () => api.get<{ code: boolean | null; slug: boolean | null }>('/platform/availability', { code, slug, exclude: excludeId }),
    enabled: !locked && ((code?.length ?? 0) >= 2 || (slug?.length ?? 0) >= 3),
  });

  const err = form.formState.errors;
  const reg = (k: keyof CollegeFormValues) => {
    const r = form.register(k);
    return {
      ...r,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        if (k === 'shortName' || k === 'code' || k === 'slug') touched.current[k] = true;
        return r.onChange(e);
      },
    };
  };
  const kind = form.watch('institution');

  return (
    <div className="flex flex-col gap-5">
      <Section n={1} title="College">
        <Field label="College name" required error={err.name?.message} className="col-span-2 max-[700px]:col-span-1">
          {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} autoFocus={autoFocus} {...reg('name')} placeholder="Meridian College of Engineering" />}
        </Field>
        <Field label="Short name" required error={err.shortName?.message}>
          {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} {...reg('shortName')} placeholder="Meridian" />}
        </Field>
        <Field label="College code" required error={err.code?.message ?? (!locked && avail.data?.code === false ? 'That code is taken' : null)} success={!locked && avail.data?.code ? 'Available' : undefined}>
          {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} mono readOnly={locked} valid={!locked && avail.data?.code === true} {...reg('code')} className={cx('uppercase', locked && 'bg-subtle text-ink-3')} />}
        </Field>
        <Field label="Workspace address" required error={err.slug?.message ?? (!locked && avail.data?.slug === false ? 'That address is taken' : null)} success={!locked && avail.data?.slug ? 'Available' : undefined} className="col-span-2 max-[700px]:col-span-1">
          {(fid, d, inv) => (
            <span className={cx('flex overflow-hidden rounded-7 border focus-within:border-accent focus-within:shadow-focus-soft', inv ? 'border-danger' : !locked && avail.data?.slug ? 'border-accent' : 'border-control')}>
              <input id={fid} aria-describedby={d} aria-invalid={inv || undefined} readOnly={locked} {...reg('slug')} className={cx('h-[34px] min-w-0 flex-1 border-none px-2.5 font-mono text-13 outline-none', locked && 'bg-subtle text-ink-3')} />
              <span className="flex items-center border-l border-control bg-subtle px-3 font-mono text-13 text-ink-3">.kalvi.app</span>
            </span>
          )}
        </Field>
      </Section>

      <Section n={2} title="Institution">
        <div className="col-span-2 flex flex-col gap-1.5 max-[700px]:col-span-1">
          <span className="text-125 font-medium text-[#2B2D31]">
            Status<span className="text-danger"> *</span>
          </span>
          <div role="radiogroup" aria-label="Status" className="grid grid-cols-3 gap-3 max-[600px]:grid-cols-1">
            {KIND_CARDS.map((c) => {
              const on = kind === c.k;
              return (
                <button
                  key={c.k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => form.setValue('institution', c.k, { shouldValidate: form.formState.isSubmitted, shouldDirty: true })}
                  className={cx('flex items-center gap-3 rounded-12 border-[1.5px] px-4 py-3.5 text-left transition-colors', on ? 'border-accent bg-accent-wash' : 'border-control bg-white hover:border-control-hover')}
                >
                  <span className={cx('flex h-9 w-9 shrink-0 items-center justify-center rounded-10', on ? 'bg-accent text-white' : 'bg-shell text-ink-3')}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={c.icon} />
                    </svg>
                  </span>
                  <b className={cx('flex-1 text-14 font-semibold', on ? 'text-accent-ink' : 'text-ink')}>{c.title}</b>
                  {on && <Icon name="check" size={15} strokeWidth={2.6} className="text-accent" />}
                </button>
              );
            })}
          </div>
          {err.institution?.message && (
            <span className="text-12 text-danger" role="alert">
              {err.institution.message}
            </span>
          )}
        </div>
        {kind !== 'UNIVERSITY' && (
          <Field label={kind === 'AUTONOMOUS' ? 'University' : 'Affiliated university'} required error={err.affiliation?.message}>
            {(fid, _d, inv) => (
              <Controller
                control={form.control}
                name="affiliation"
                render={({ field }) => (
                  <ComboSelect id={fid} invalid={inv} noun="university" placeholder="Pick the university" options={[...UNIVERSITIES]} value={field.value ? [field.value] : []} onChange={(v) => field.onChange(v[0] ?? '')} />
                )}
              />
            )}
          </Field>
        )}
        <Field label="College type" required>
          {(fid) => (
            <Select id={fid} {...form.register('type')}>
              {COLLEGE_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          )}
        </Field>
      </Section>

      <Section n={3} title="Location & users">
        <Field label="City" required error={err.city?.message}>
          {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} {...reg('city')} placeholder="Chennai" />}
        </Field>
        <Field label="State" required error={err.state?.message}>
          {(fid, d, inv) => (
            <Select id={fid} aria-describedby={d} invalid={inv} {...form.register('state')}>
              <option value="" disabled>
                Pick the state
              </option>
              {INDIAN_STATES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Approx. users" required error={err.students?.message}>
          {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} inputMode="numeric" {...reg('students')} placeholder="1200" />}
        </Field>
        <Field label="College email domain" optional error={err.emailDomain?.message}>
          {(fid, d, inv) => <Input id={fid} aria-describedby={d} invalid={inv} {...reg('emailDomain')} placeholder="meridian.edu.in" />}
        </Field>
      </Section>
    </div>
  );
}
