'use client';

/**
 * Report settings → properties of what's selected in the outline, shown at the top: a block (text, style, place…),
 * paper & margins, branding & logo, the watermark, the header, or the table & grouping. The Signatures block also
 * carries its signers.
 */
import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from 'react';
import { Button, Input, OptionCard, Segmented, Select, Textarea, Toggle } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { COLUMN_ALIGN, inSlot, logoPlace, placeLogo, SLOT_IDS, SLOT_LABEL, TOKENS, type Block, type LogoPlace, type ReportSettings, type ReportTemplate, type SlotId } from '../template';
import { KIND_ICON, KIND_LABEL, moveBlock, type Selection } from './Outline';
import s from './settings.module.css';

const SWATCHES = ['#1F3B6E', '#1D5D52', '#2F5D8A', '#7A3E00', '#5B2A86', '#7B2D26', '#17181B'];

function Field({ label, hint, wide, children }: { label: string; hint?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cx(s.prop, wide && s.propWide)}>
      <span className={s.propLabel}>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      {children}
    </div>
  );
}
function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={s.switchRow}>
      <Toggle checked={checked} onChange={onChange} label={label} />
      <span className={s.propLabel}>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}
const Err = ({ id, text }: { id?: string; text?: string }) => (text ? <em id={id} className={s.err}>{text}</em> : null);

/** What the logo pieces can do: add to the library (returns the new logo's id), rename, remove. Absent = view only. */
export type LogoActions = { busy: boolean; error?: string; onUpload: (f: File) => Promise<string | null>; onRename: (id: string, name: string) => void; onRemove: (id: string) => void };

/** One logo choice: its picture (or the initials badge) and its name. */
function LogoTile({ src, initials, accent, label, sub, on, onClick }: { src: string | null; initials: string; accent: string; label: string; sub?: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={cx(s.logoTile, on && s.logoTileOn)} title={sub ? `${label} — ${sub}` : label}>
      <span className={s.logoThumb}>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="" />
        ) : (
          <span className={s.logoInitials} style={{ background: accent }}>{initials}</span>
        )}
      </span>
      <span className={s.logoLabel}>{label}</span>
      {sub && <span className={s.logoSub}>{sub}</span>}
    </button>
  );
}

/** Pick a logo: (the default,) the college logo, initials, or any library logo. */
function LogoPicker({ id, value, onChange, settings, initials, accent, defaultLabel, label }: { id?: string; value: string; onChange: (v: string) => void; settings: ReportSettings; initials: string; accent: string; defaultLabel?: string; label: string }) {
  return (
    <div id={id} className={s.logoGrid} role="radiogroup" aria-label={label} tabIndex={-1}>
      {defaultLabel !== undefined && <LogoTile src={null} initials="↺" accent="var(--color-ink-5)" label="Default logo" sub={defaultLabel} on={value === ''} onClick={() => onChange('')} />}
      <LogoTile src={settings.logos.college} initials={initials} accent={accent} label="College logo" sub={settings.logos.college ? 'College profile' : 'None yet — initials'} on={value === 'college'} onClick={() => onChange('college')} />
      <LogoTile src={null} initials={initials} accent={accent} label="Initials" sub="On the accent colour" on={value === 'initials'} onClick={() => onChange('initials')} />
      {settings.logos.library.map((l) => <LogoTile key={l.id} src={l.src} initials={initials} accent={accent} label={l.name} sub="Library" on={value === l.id} onClick={() => onChange(l.id)} />)}
    </div>
  );
}

/** Add a logo: drag a file in, browse, or paste. PNG or JPG up to 1 MB (PDFs can embed only those). */
function LogoDrop({ actions, onAdded, compact }: { actions: LogoActions; onAdded?: (id: string) => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = async (files: FileList | null | undefined) => {
    const f = files?.[0];
    if (!f) return;
    const id = await actions.onUpload(f);
    if (id) onAdded?.(id);
  };
  return (
    <div
      id="rs-logo"
      tabIndex={0}
      className={cx(s.drop, compact && s.dropCompact, over && s.dropOver, actions.error && s.dropError)}
      onDragOver={(e: DragEvent) => (e.preventDefault(), setOver(true))}
      onDragLeave={() => setOver(false)}
      onDrop={(e: DragEvent) => (e.preventDefault(), setOver(false), void take(e.dataTransfer.files))}
      onPaste={(e: ClipboardEvent) => void take(e.clipboardData.files)}
      aria-describedby={actions.error ? 'rs-logo-err' : undefined}
    >
      <span className={s.dropIcon} aria-hidden="true"><Icon name="upload" size={16} /></span>
      <span className={s.dropText}>
        <b>{compact ? 'Upload a logo' : 'Drop a logo here, paste it, or browse'}</b>
        <span>PNG or JPG, up to 1 MB · a transparent PNG looks best</span>
      </span>
      <span className="flex-1" />
      <Button size="sm" icon="upload" loading={actions.busy} onClick={() => input.current?.click()}>Browse</Button>
      <input ref={input} type="file" accept=".png,.jpg,.jpeg,image/png,image/jpeg" hidden onChange={(e) => (void take(e.target.files), (e.target.value = ''))} />
      <Err id="rs-logo-err" text={actions.error} />
    </div>
  );
}

/** The college's report logos: rename or remove each, add more. */
function LogoLibrary({ settings, actions }: { settings: ReportSettings; actions: LogoActions }) {
  const lib = settings.logos.library;
  return (
    <div className={s.library}>
      {lib.map((l) => (
        <div key={l.id} className={s.libRow}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={l.src} alt="" className={s.libThumb} />
          <Input
            aria-label={`Name of ${l.name}`}
            defaultValue={l.name}
            maxLength={40}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== l.name) actions.onRename(l.id, v);
              else e.target.value = l.name;
            }}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            className="h-8! text-13!"
          />
          <Button size="sm" variant="ghost" icon="trash" disabled={actions.busy} onClick={() => actions.onRemove(l.id)}>Remove</Button>
        </div>
      ))}
      {lib.length < settings.limits.logos ? <LogoDrop actions={actions} /> : <p className={s.note}>The library is full ({settings.limits.logos} logos). Remove one to add another.</p>}
    </div>
  );
}

function Head({ icon, title, sub, children }: { icon: IconName; title: string; sub: string; children?: ReactNode }) {
  return (
    <div className={s.propsHead}>
      <span className={s.propsIcon}><Icon name={icon} size={14} /></span>
      <span className={s.propsTitle}>
        <b>{title || 'Untitled block'}</b>
        <span>{sub}</span>
      </span>
      <span className="flex-1" />
      {children}
    </div>
  );
}

/** The selected block's properties. */
function BlockProps({ t, b, errors, settings, initials, logos, onChange, onSelect }: { t: ReportTemplate; b: Block; errors: Record<string, string>; settings: ReportSettings; initials: string; logos?: LogoActions; onChange: (t: ReportTemplate) => void; onSelect: (s: Selection) => void }) {
  const text = useRef<HTMLTextAreaElement>(null);
  const update = (patch: Partial<Block>) => onChange({ ...t, blocks: t.blocks.map((x) => (x.id === b.id ? { ...x, ...patch } : x)) });
  const siblings = inSlot(t, b.slot);
  const at = siblings.findIndex((x) => x.id === b.id);
  const inColumn = !!COLUMN_ALIGN[b.slot];
  // The first logo stays (hide it instead); extra logos, text blocks and dividers can be deleted.
  const removable = b.kind === 'text' || b.kind === 'divider' || (b.kind === 'logo' && t.blocks.filter((x) => x.kind === 'logo').length > 1);
  const accent = t.brand.accent || settings.college.brandColor;
  const defaultName = t.brand.logo === 'college' ? 'College logo' : t.brand.logo === 'initials' ? 'Initials' : settings.logos.library.find((l) => l.id === t.brand.logo)?.name ?? 'College logo';
  const insert = (token: string) => {
    const el = text.current;
    const v = `{${token}}`;
    if (!el) return update({ text: `${b.text}${v}` });
    const start = el.selectionStart ?? b.text.length;
    const end = el.selectionEnd ?? start;
    update({ text: `${b.text.slice(0, start)}${v}${b.text.slice(end)}` });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + v.length, start + v.length);
    });
  };
  const signers = t.signature.signers;
  const setSign = (patch: Partial<ReportTemplate['signature']>) => onChange({ ...t, signature: { ...t.signature, ...patch } });
  return (
    <>
      <Head icon={KIND_ICON[b.kind]} title={b.name} sub={`${KIND_LABEL[b.kind]} · ${b.pos ? 'Placed freely on the page' : SLOT_LABEL[b.slot]}`}>
        <div className={s.placeRow}>
          <Select aria-label="Place on the page" value={b.slot} onChange={(e) => onChange(moveBlock(t, b.id, e.target.value as SlotId, 99))} className="h-8! w-[190px]! text-13!">
            {SLOT_IDS.map((id) => <option key={id} value={id}>{SLOT_LABEL[id]}</option>)}
          </Select>
          <button type="button" className={s.iconBtn} aria-label="Move up" title="Move up" disabled={at <= 0} onClick={() => onChange(moveBlock(t, b.id, b.slot, at - 1))}><Icon name="chevDown" size={14} className="rotate-180" /></button>
          <button type="button" className={s.iconBtn} aria-label="Move down" title="Move down" disabled={at < 0 || at >= siblings.length - 1} onClick={() => onChange(moveBlock(t, b.id, b.slot, at + 1))}><Icon name="chevDown" size={14} /></button>
        </div>
        {removable && <Button size="sm" variant="ghost" icon="trash" onClick={() => (onChange({ ...t, blocks: t.blocks.filter((x) => x.id !== b.id) }), onSelect({ type: 'page' }))}>Delete</Button>}
      </Head>
      <div className={s.props}>
        <Field label="Name">
          <Input id="rs-block-name" value={b.name} maxLength={40} invalid={!!errors[`block.${b.id}.name`]} onChange={(e) => update({ name: e.target.value })} className="h-8! text-13!" />
          <Err text={errors[`block.${b.id}.name`]} />
        </Field>
        {b.kind === 'text' && (
          <>
            <Field label="Style">
              <Segmented size="sm" label="Text style" value={b.style} onChange={(v) => update({ style: v })} options={[{ value: 'title', label: 'Title' }, { value: 'heading', label: 'Heading' }, { value: 'body', label: 'Body' }, { value: 'small', label: 'Small' }]} />
            </Field>
            <Field label="Colour">
              <Segmented size="sm" label="Text colour" value={b.tone} onChange={(v) => update({ tone: v })} options={[{ value: 'ink', label: 'Dark' }, { value: 'muted', label: 'Grey' }, { value: 'accent', label: 'Accent' }]} />
            </Field>
            <Field label="Text" hint="words and placeholders — {college} becomes the college name" wide>
              <Textarea id="rs-block-text" ref={text} rows={2} maxLength={300} value={b.text} invalid={!!errors[`block.${b.id}.text`]} onChange={(e) => update({ text: e.target.value })} className="min-h-[52px]! text-13!" placeholder="e.g. Office of the Training & Placement Cell, {city}" />
              <Err text={errors[`block.${b.id}.text`]} />
              <div className={s.tokens} role="group" aria-label="Insert a placeholder">
                {TOKENS.map((tk) => <button key={tk.key} type="button" className={s.token} title={tk.hint} onClick={() => insert(tk.key)}>{`{${tk.key}}`}</button>)}
              </div>
            </Field>
          </>
        )}
        {b.kind === 'logo' && (
          <Field label="Position" hint={b.pos ? 'dragged on the page — pick one to put it back' : 'or drag the logo anywhere on the page'}>
            <Segmented<LogoPlace> size="sm" label="Position" value={logoPlace(b)} onChange={(v) => onChange(placeLogo(t, b.id, v))} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }, { value: 'both', label: 'Both sides' }]} />
          </Field>
        )}
        {b.kind === 'logo' && b.pos && (
          <div className={s.switches}>
            <Switch label="Show on every page" hint="Off: the first page only" checked={b.pos.every} onChange={(v) => update({ pos: { ...b.pos!, every: v } })} />
            <Switch label="Mirror on the other side" hint="The same logo at the matching spot across the page" checked={!!b.pair} onChange={(v) => update({ pair: v })} />
          </div>
        )}
        {b.kind === 'text' && (
          <Field label="Alignment" hint={inColumn ? 'follows its column' : undefined}>
            <Segmented size="sm" label="Alignment" disabled={inColumn} value={inColumn ? COLUMN_ALIGN[b.slot]! : b.align} onChange={(v) => update({ align: v })} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }]} />
          </Field>
        )}
        {b.kind === 'logo' && (
          <>
            <Field label="Size">
              <Segmented size="sm" label="Logo size" value={b.size} onChange={(v) => update({ size: v })} options={[{ value: 'sm', label: 'Small' }, { value: 'md', label: 'Medium' }, { value: 'lg', label: 'Large' }]} />
            </Field>
            <Field label="Image" hint={logos ? 'pick one, or upload a new logo' : 'pick one — settings managers add logos in Report settings'} wide>
              <LogoPicker id="rs-block-image" label="Image" value={b.image} onChange={(v) => update({ image: v })} settings={settings} initials={initials} accent={accent} defaultLabel={defaultName} />
              <Err text={errors[`block.${b.id}.image`]} />
              {logos && settings.logos.library.length < settings.limits.logos && <LogoDrop actions={logos} compact onAdded={(id) => update({ image: id })} />}
            </Field>
          </>
        )}
        {b.kind === 'divider' && (
          <Field label="Line">
            <Segmented size="sm" label="Divider line" value={b.line} onChange={(v) => update({ line: v })} options={[{ value: 'accent', label: 'Accent bar' }, { value: 'hairline', label: 'Hairline' }, { value: 'double', label: 'Double' }]} />
          </Field>
        )}
        {b.kind === 'summary' && <p className={s.note}>Each report’s headline figures, such as Students and Final selected, in small boxes.</p>}
        {b.kind === 'signature' && (
          <>
            <Field label="Position">
              <Segmented size="sm" label="Signature position" value={t.signature.align} onChange={(v) => setSign({ align: v })} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'spread', label: 'Spread across' }]} />
            </Field>
            <Field label="Signers" hint="leave a caption blank to use each report’s own signatory — after the table they sign the last page, in the footer every page" wide>
              <div className={s.signers}>
                {signers.map((x, i) => (
                  <div key={i} className={s.signer}>
                    <span className={s.signerNo}>{i + 1}</span>
                    <div className={s.stack}>
                      <Input id={`rs-signer-${i}-label`} aria-label={`Signer ${i + 1} caption`} value={x.label} maxLength={60} invalid={!!errors[`signer.${i}.label`]} placeholder="Report’s signatory, e.g. Placement Officer" onChange={(e) => setSign({ signers: signers.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)) })} className="h-8! text-13!" />
                      <Err text={errors[`signer.${i}.label`]} />
                    </div>
                    <div className={s.stack}>
                      <Input id={`rs-signer-${i}-name`} aria-label={`Signer ${i + 1} name`} value={x.name} maxLength={60} invalid={!!errors[`signer.${i}.name`]} placeholder="Name (optional)" onChange={(e) => setSign({ signers: signers.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)) })} className="h-8! text-13!" />
                      <Err text={errors[`signer.${i}.name`]} />
                    </div>
                    <button type="button" className={s.iconBtn} aria-label={`Remove signer ${i + 1}`} title="Remove" disabled={signers.length === 1} onClick={() => setSign({ signers: signers.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></button>
                  </div>
                ))}
                <div className={s.signerActions}>
                  <Button size="sm" icon="plus" disabled={signers.length >= 3} onClick={() => setSign({ signers: [...signers, { label: '', name: '' }] })}>Add signer</Button>
                  <span>{signers.length >= 3 ? 'Up to three signers' : `${3 - signers.length} more allowed`}</span>
                </div>
              </div>
            </Field>
          </>
        )}
      </div>
    </>
  );
}

/**
 * `report` = customising one report in its print preview: Paper & margins also holds the report's title, and the
 * logo can't be uploaded from there (that changes the college's settings).
 */
export function Properties({ t, sel, settings, errors, initials, logos, report, onChange, onSelect }: { t: ReportTemplate; sel: Selection; settings: ReportSettings; errors: Record<string, string>; initials: string; logos?: LogoActions; report?: { title: string; placeholder: string; onTitle: (v: string) => void }; onChange: (t: ReportTemplate) => void; onSelect: (s: Selection) => void }) {
  const set = <K extends keyof ReportTemplate>(key: K, patch: Partial<ReportTemplate[K]>) => onChange({ ...t, [key]: { ...(t[key] as object), ...patch } });
  if (sel.type === 'block') {
    const b = t.blocks.find((x) => x.id === sel.id);
    if (b) return <BlockProps key={b.id} t={t} b={b} errors={errors} settings={settings} initials={initials} logos={logos} onChange={onChange} onSelect={onSelect} />;
  }
  if (sel.type === 'branding') {
    const custom = !!t.brand.accent && !SWATCHES.some((c) => c.toLowerCase() === t.brand.accent.toLowerCase());
    return (
      <>
        <Head icon="sparkle" title="Branding & logo" sub="Accent colour, the default logo (Logo blocks and the logo watermark use it unless they pick their own) and the college’s logo library" />
        <div className={s.props}>
          <Field label="Accent colour" wide>
            <div className={s.swatches} role="radiogroup" aria-label="Accent colour">
              <button type="button" role="radio" aria-checked={!t.brand.accent} title={`College colour ${settings.college.brandColor}`} onClick={() => set('brand', { accent: '' })} className={cx(s.swatch, s.swatchCollege, !t.brand.accent && s.swatchOn)} style={{ background: settings.college.brandColor }}>
                <span>College</span>
              </button>
              {SWATCHES.filter((c) => c.toLowerCase() !== settings.college.brandColor.toLowerCase()).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={t.brand.accent.toLowerCase() === c.toLowerCase()} aria-label={c} title={c} onClick={() => set('brand', { accent: c })} className={cx(s.swatch, t.brand.accent.toLowerCase() === c.toLowerCase() && s.swatchOn)} style={{ background: c }} />
              ))}
              <label className={cx(s.swatch, s.swatchCustom, custom && s.swatchOn)} title="Any colour" style={custom ? { background: t.brand.accent } : undefined}>
                <Icon name="plus" size={12} />
                <input type="color" aria-label="Pick any colour" value={t.brand.accent || settings.college.brandColor} onChange={(e) => set('brand', { accent: e.target.value.toUpperCase() })} />
              </label>
            </div>
          </Field>
          <Field label="Default logo" hint="used by Logo blocks set to “Default logo” and by the logo watermark" wide>
            <LogoPicker label="Default logo" value={t.brand.logo} onChange={(v) => set('brand', { logo: v })} settings={settings} initials={initials} accent={t.brand.accent || settings.college.brandColor} />
            <Err text={errors['brand.logo']} />
          </Field>
          <Field label="Logo library" hint={`${settings.logos.library.length} of ${settings.limits.logos} · college, university, accreditation or department logos`} wide>
            {logos ? <LogoLibrary settings={settings} actions={logos} /> : <p className={s.note}>{settings.logos.library.length ? `${settings.logos.library.length} logos — pick them above or in a Logo block.` : 'No logos yet.'} Settings managers add logos in Report settings.</p>}
          </Field>
        </div>
      </>
    );
  }
  if (sel.type === 'watermark') {
    const w = t.watermark;
    return (
      <>
        <Head icon="eye" title="Watermark" sub="Faint text or the logo behind every page — each report can switch it off" />
        <div className={s.props}>
          <Field label="Watermark">
            <Segmented size="sm" label="Watermark" value={w.kind} onChange={(v) => set('watermark', { kind: v })} options={[{ value: 'none', label: 'Off' }, { value: 'text', label: 'Text' }, { value: 'logo', label: 'Logo' }]} />
          </Field>
          {w.kind === 'text' && (
            <Field label="Text">
              <Input id="rs-watermark-text" value={w.text} maxLength={40} invalid={!!errors['watermark.text']} onChange={(e) => set('watermark', { text: e.target.value })} placeholder="CONFIDENTIAL" className="h-8! text-13!" />
              <Err text={errors['watermark.text']} />
            </Field>
          )}
          {w.kind !== 'none' && (
            <>
              <Field label="Strength">
                <Segmented size="sm" label="Strength" value={w.opacity} onChange={(v) => set('watermark', { opacity: v })} options={[{ value: 'faint', label: 'Faint' }, { value: 'light', label: 'Light' }, { value: 'medium', label: 'Medium' }]} />
              </Field>
              <Field label="Angle">
                <Segmented size="sm" label="Angle" value={w.angle} onChange={(v) => set('watermark', { angle: v })} options={[{ value: 'diagonal', label: 'Diagonal' }, { value: 'horizontal', label: 'Level' }]} />
              </Field>
              <Field label="Size">
                <Segmented size="sm" label="Watermark size" value={w.size} onChange={(v) => set('watermark', { size: v })} options={[{ value: 'sm', label: 'Small' }, { value: 'md', label: 'Medium' }, { value: 'lg', label: 'Large' }]} />
              </Field>
            </>
          )}
        </div>
      </>
    );
  }
  if (sel.type === 'header') {
    return (
      <>
        <Head icon="arrange" title="Header" sub="Left, centre and right columns, then a full-width strip — drag blocks into them in the outline" />
        <div className={s.props}>
          <Switch label="Repeat the header on every page" hint="Off: only the first page has it" checked={t.header.repeat} onChange={(v) => set('header', { repeat: v })} />
        </div>
      </>
    );
  }
  if (sel.type === 'table') {
    return (
      <>
        <Head icon="columns" title="Table & grouping" sub="Lines, shading and headings — and how grouped rows (students by department, drives by company…) are shown" />
        <div className={s.props}>
          <Field label="Lines">
            <Segmented size="sm" label="Table lines" value={t.table.lines} onChange={(v) => set('table', { lines: v })} options={[{ value: 'grid', label: 'Grid' }, { value: 'rows', label: 'Rows only' }]} />
          </Field>
          <Field label="Shading">
            <Segmented size="sm" label="Shading" value={t.table.shade} onChange={(v) => set('table', { shade: v })} options={[{ value: 'none', label: 'None' }, { value: 'rows', label: 'Alternate rows' }, { value: 'groups', label: 'Alternate groups' }]} />
          </Field>
          <Field label="Serial numbers">
            <Segmented size="sm" label="Serial numbers" value={t.grouping.numbering} onChange={(v) => set('grouping', { numbering: v })} options={[{ value: 'continuous', label: 'Continuous' }, { value: 'restart', label: 'Restart per group' }]} />
          </Field>
          <Field label="Grouped rows" wide>
            <div className={s.cards3} role="radiogroup" aria-label="Grouped rows">
              {([
                ['merge', 'Merged cells', 'The group’s cell spans its rows'],
                ['heading', 'Heading rows', 'A row above each group names it'],
                ['repeat', 'On every row', 'Each row repeats its group'],
              ] as const).map(([v, title, sub]) => (
                <OptionCard key={v} selected={t.grouping.style === v} onSelect={() => set('grouping', { style: v })}>
                  <span className={s.cardText}><b>{title}</b><span>{sub}</span></span>
                </OptionCard>
              ))}
            </div>
          </Field>
          <div className={s.switches}>
            <Switch label="Shade the column headings" checked={t.table.headerFill} onChange={(v) => set('table', { headerFill: v })} />
            <Switch label="Repeat column headings on every page" checked={t.table.repeatHead} onChange={(v) => set('table', { repeatHead: v })} />
            <Switch label="Keep a group on one page when it fits" checked={t.grouping.keepTogether} onChange={(v) => set('grouping', { keepTogether: v })} />
            <Switch label="Start each group on a new page" checked={t.grouping.newPage} onChange={(v) => set('grouping', { newPage: v })} />
            <Switch label="Subtotal after each group" hint="e.g. B.E. · CSE · 12 students" checked={t.grouping.subtotal} onChange={(v) => set('grouping', { subtotal: v })} />
          </div>
        </div>
      </>
    );
  }
  // Paper & margins
  return (
    <>
      <Head icon="file" title={report ? 'This report' : 'Paper & margins'} sub={report ? 'Its title, paper and margins — changes here apply to this report only' : 'A4 for every report — each report can still switch its own orientation'} />
      <div className={s.props}>
        {report && (
          <Field label="Report title" hint="fills {report}">
            <Input id="rs-report-title" value={report.title} placeholder={report.placeholder} maxLength={120} onChange={(e) => report.onTitle(e.target.value)} className="h-8! w-[300px]! text-13!" />
          </Field>
        )}
        <Field label="Orientation">
          <Segmented size="sm" label="Orientation" value={t.page.orientation} onChange={(v) => set('page', { orientation: v })} options={[{ value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' }]} />
        </Field>
        <Field label="Margins">
          <Segmented size="sm" label="Margins" value={t.page.margins} onChange={(v) => set('page', { margins: v })} options={[{ value: 'narrow', label: 'Narrow' }, { value: 'normal', label: 'Normal' }, { value: 'wide', label: 'Wide' }]} />
        </Field>
        <Field label="Text size">
          <Segmented size="sm" label="Text size" value={t.page.textSize} onChange={(v) => set('page', { textSize: v })} options={[{ value: 'small', label: 'Small' }, { value: 'normal', label: 'Normal' }, { value: 'large', label: 'Large' }]} />
        </Field>
      </div>
    </>
  );
}
