'use client';

/**
 * Print preview for any report (Companies, Drives, People, drive results): real A4 pages on a canvas (page through,
 * fit, zoom), a Fields panel to pick and order columns, and a Layout panel. The page follows the college's Report
 * settings; in Layout, anyone can customise it for this report alone — the same outline (drag blocks to move them)
 * and properties as Report settings — then reset it, or (with settings access) make it the college default.
 * Rows are measured and packed onto pages; groups stay together when they fit (if the settings say so), otherwise
 * they continue ("contd.") on the next page. Print sends exactly these pages to the printer.
 */
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { Button, Checkbox, ErrorState, MenuItem, MenuLabel, Popover, Segmented, Skeleton, useToast } from '@/components/ui';
import { useOverlay } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { LogoDesigner } from './LogoDesigner';
import { Pages } from './Pages';
import { A4, SHEET_CSS, printDocument } from './printSheet';
import { defaultFields, exportExcel, exportPdf, fieldOf, loadFields, loadLayout, reportContext, saveFields, saveLayout, visibleFields, type FieldsPref, type ReportData, type ReportSpec } from './model';
import { Outline, type Selection } from './settings/Outline';
import { Properties } from './settings/Properties';
import { useLogoActions, withoutLogo } from './settings/useLogoActions';
import { locate, validate } from './settings/validate';
import { defaultLayout, REPORT_SETTINGS_KEY, templateKey, useReportSettings, type ReportLayout, type ReportSettings, type ReportTemplate } from './template';
import styles from './print.module.css';
import rs from './settings/settings.module.css';

type Mode = 'fields' | 'layout';

// ───────────────────────────── Panels ─────────────────────────────

function FieldsPanel({ spec, pref, onChange }: { spec: ReportSpec; pref: FieldsPref; onChange: (p: FieldsPref) => void }) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const move = (key: string, to: number) => {
    const order = pref.order.filter((k) => k !== key);
    order.splice(Math.max(0, Math.min(order.length, to)), 0, key);
    onChange({ ...pref, order });
    setMoved(key);
  };
  const toggle = (key: string) => {
    const on = pref.on.includes(key);
    if (on && pref.on.length === 1) return;
    onChange({ ...pref, on: on ? pref.on.filter((k) => k !== key) : [...pref.on, key] });
  };
  useEffect(() => {
    if (!moved) return;
    const t = setTimeout(() => setMoved(null), 600);
    return () => clearTimeout(t);
  }, [moved, pref.order]);
  return (
    <>
      <p className={styles.panelHint}>Tick a field to show it as a column. Drag rows or use the arrows to order them — top to bottom here is left to right on the page.</p>
      <ol className={styles.fieldList}>
        {pref.order.map((key, i) => {
          const f = fieldOf(spec, key)!;
          const on = pref.on.includes(key);
          return (
            <li
              key={key}
              draggable
              onDragStart={(e: DragEvent) => (setDrag(key), e.dataTransfer.setData('text/plain', key), (e.dataTransfer.effectAllowed = 'move'))}
              onDragOver={(e) => (e.preventDefault(), setOver(key))}
              onDragLeave={() => setOver((o) => (o === key ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                if (drag && drag !== key) move(drag, pref.order.filter((k) => k !== drag).indexOf(key));
                setDrag(null);
                setOver(null);
              }}
              onDragEnd={() => (setDrag(null), setOver(null))}
              className={cx(styles.fieldRow, !on && styles.fieldOff, drag === key && styles.dragging, over === key && drag !== key && styles.dropTarget, moved === key && styles.justMoved)}
            >
              <span className={styles.grip} aria-hidden="true"><Icon name="grip" size={14} strokeWidth={3} /></span>
              <Checkbox checked={on} onChange={() => toggle(key)} label={`Show ${f.label}`} disabled={on && pref.on.length === 1} />
              <button type="button" className={styles.fieldLabel} onClick={() => toggle(key)}>{f.label}</button>
              <span className={styles.sectionTag}>{f.section}</span>
              <button type="button" className={styles.arrow} aria-label={`Move ${f.label} up`} disabled={i === 0} onClick={() => move(key, i - 1)}><Icon name="chevDown" size={13} className="rotate-180" /></button>
              <button type="button" className={styles.arrow} aria-label={`Move ${f.label} down`} disabled={i === pref.order.length - 1} onClick={() => move(key, i + 1)}><Icon name="chevDown" size={13} /></button>
            </li>
          );
        })}
      </ol>
      <div className={styles.panelActions}>
        <Button size="sm" variant="ghost" onClick={() => onChange({ ...pref, on: [...pref.order] })}>Show all</Button>
        <Button size="sm" variant="ghost" icon="history" onClick={() => onChange(defaultFields(spec))}>Default columns</Button>
      </div>
    </>
  );
}

// ───────────────────────────── Modal ─────────────────────────────

export function PrintPreview({ open, onClose, data, spec }: { open: boolean; onClose: () => void; data: ReportData; spec: ReportSpec }) {
  const toast = useToast();
  const qc = useQueryClient();
  const settings = useReportSettings();
  const modal = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const sheets = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [mode, setMode] = useState<Mode>('fields');
  const [saved, setPref] = useState<FieldsPref>(() => defaultFields(spec));
  // The column choice for THIS report's columns. A report can change its columns while the preview stays mounted —
  // the candidate report drops the grouping column for "No grouping" — so names it no longer has are left out and
  // new ones added at the end, before anything draws (the saved choice is reloaded when the preview opens).
  const pref = useMemo<FieldsPref>(() => {
    const known = (k: string) => !!fieldOf(spec, k);
    const order = [...saved.order.filter(known), ...spec.fields.map((f) => f.key).filter((k) => !saved.order.includes(k))];
    const on = saved.on.filter(known);
    return { order, on: on.length ? on : defaultFields(spec).on };
  }, [saved, spec]);
  const [layout, setLayout] = useState<ReportLayout>(() => defaultLayout(spec.layout));
  const [zoom, setZoom] = useState<number | null>(null);
  const [fit, setFit] = useState(0.8);
  const [current, setCurrent] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<Selection>({ type: 'page' });
  const [promoting, setPromoting] = useState(false);
  // Settings managers can add logos to the college library from here too.
  const logos = useLogoActions(!!settings.data?.canEdit, (id) => setLayout((l) => (l.template ? { ...l, template: withoutLogo(l.template, id) } : l)));
  useOverlay(modal, open, onClose);

  useEffect(() => {
    if (!open) return;
    setPref(loadFields(spec));
    setLayout(loadLayout(spec));
    setZoom(null);
    setCurrent(0);
  }, [open, spec]);
  const updatePref = (p: FieldsPref) => (setPref(p), saveFields(spec, p));
  const updateLayout = (l: ReportLayout) => (setLayout(l), saveLayout(spec, l));
  const fields = useMemo(() => visibleFields(spec, pref), [spec, pref]);
  const ctx = useMemo(() => (settings.data ? reportContext(settings.data, spec, data, layout) : null), [settings.data, spec, data, layout]);
  const size = A4[ctx?.template.page.orientation ?? 'landscape'];
  const title = layout.title || spec.layout.title || data.title;

  // Customising this report: the designer edits the report's own copy, starting from the college's template.
  const college = settings.data?.template;
  const working: ReportTemplate | null = layout.template ?? (college ? { ...college, page: { ...college.page, orientation: spec.layout.orientation ?? college.page.orientation } } : null);
  const customised = !!layout.template;
  const stale = customised && !!college && layout.basedOn !== templateKey(college);
  const edit = (t: ReportTemplate) => updateLayout({ ...layout, template: t, basedOn: layout.basedOn ?? (college ? templateKey(college) : null) });
  const resetToCollege = () => (updateLayout({ ...layout, template: null, basedOn: null }), toast({ message: 'This report follows the college’s report settings again' }));
  const makeDefault = async () => {
    if (!layout.template || !settings.data) return;
    const errs = validate(layout.template, settings.data);
    const first = Object.keys(errs)[0];
    if (first) {
      setSel(locate(first, layout.template).sel);
      toast({ message: errs[first]!, tone: 'error' });
      return;
    }
    setPromoting(true);
    try {
      const res = await api.put<ReportSettings>('/college/report-settings', layout.template);
      qc.setQueryData(REPORT_SETTINGS_KEY, res);
      updateLayout({ ...layout, template: null, basedOn: null });
      toast({ message: 'Saved as the college default — every report now uses this layout' });
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    } finally {
      setPromoting(false);
    }
  };
  // Clicking a part of a page selects it — a block (a logo, say) opens Layout from Fields too.
  const select = (s: Selection) => (setMode('layout'), setSel(s));
  const pick = (target: HTMLElement) => {
    const b = target.closest<HTMLElement>('[data-b]')?.dataset.b;
    if (b) return select({ type: 'block', id: b });
    if (mode !== 'layout') return;
    if (target.closest('.rp-table')) return setSel({ type: 'table' });
    if (target.closest('.rp-header')) return setSel({ type: 'header' });
  };
  const highlight = mode !== 'layout' ? null : sel.type === 'block' ? `[data-b="${sel.id}"]` : sel.type === 'table' ? '.rp-table' : sel.type === 'header' ? '.rp-header' : null;

  // Fit-to-width zoom follows the canvas size.
  useEffect(() => {
    const el = canvas.current;
    if (!open || !el) return;
    const update = () => setFit(Math.max(0.3, Math.min(1.5, Math.floor(((el.clientWidth - 56) / size.w) * 100) / 100)));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, size.w]);
  const scale = zoom ?? fit;

  const goTo = (i: number) => {
    const target = sheets.current?.children[Math.max(0, Math.min(pageCount - 1, i))] as HTMLElement | undefined;
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const onScroll = () => {
    const box = canvas.current?.getBoundingClientRect();
    if (!box || !sheets.current) return;
    let at = 0;
    Array.from(sheets.current.children).forEach((s, i) => {
      if (s.getBoundingClientRect().top <= box.top + box.height / 3) at = i;
    });
    setCurrent(at);
  };

  const print = () => {
    if (!sheets.current || !ctx) return;
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    Object.assign(frame.style, { position: 'fixed', width: '0', height: '0', border: '0', right: '0', bottom: '0' });
    document.body.appendChild(frame);
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(printDocument(sheets.current.innerHTML, title, ctx.template.page.orientation));
    doc.close();
    setTimeout(() => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      setTimeout(() => frame.remove(), 1000);
    }, 250);
  };
  // Ctrl/⌘ + P prints these pages rather than the app screen.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        print();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const pdf = async () => {
    setBusy(true);
    try {
      await exportPdf(spec, data, fields, layout, settings.data);
      toast({ message: 'PDF downloaded' });
    } catch (e) {
      toast({ message: `Couldn’t create the PDF — ${(e as Error).message}`, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  const excel = async () => {
    try {
      await exportExcel(spec, data, fields, layout, settings.data);
      toast({ message: 'Excel downloaded' });
    } catch (e) {
      toast({ message: `Couldn’t create the workbook — ${(e as Error).message}`, tone: 'error' });
    }
  };

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className={styles.overlay}>
      <style>{SHEET_CSS}</style>
      <div className={styles.backdrop} aria-hidden="true" />
      <div ref={modal} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={styles.modal}>
        <header className={styles.top}>
          <span className={styles.titleIcon} aria-hidden="true"><Icon name="file" size={15} /></span>
          <div className={styles.titleText}>
            <h2 id={titleId}>Print preview</h2>
            <span>Review, customise, download or print.</span>
          </div>
          <Segmented
            label="Customise"
            value={mode}
            onChange={setMode}
            className={styles.modeSwitch}
            options={[
              { value: 'fields', label: <span className={styles.modeLabel}><Icon name="columns" size={13} />Fields</span> },
              { value: 'layout', label: <span className={styles.modeLabel}><Icon name="density" size={13} />Layout</span> },
            ]}
          />
          <button type="button" onClick={onClose} aria-label="Close preview" className={styles.close}><Icon name="x" size={15} /></button>
        </header>

        <div className={styles.body}>
          <aside className={styles.panel} aria-label={mode === 'fields' ? 'Fields' : 'Layout'}>
            {mode === 'fields' ? (
              <div key={mode} className={styles.panelScroll}>
                <FieldsPanel spec={spec} pref={pref} onChange={updatePref} />
              </div>
            ) : working ? (
              <Outline t={working} sel={sel} errors={{}} pageLabel="This report" maxLogos={settings.data?.limits.logoBlocks} className={styles.outline} onSelect={setSel} onChange={edit} />
            ) : (
              <div className={cx(styles.panelScroll, 'flex flex-col gap-2')}>{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} h={28} />)}</div>
            )}
          </aside>

          <section className={styles.stage} aria-label="Pages">
            {mode === 'layout' && working && settings.data && (
              <>
                <div className={cx(styles.customBar, customised && styles.customBarOn)} role="status">
                  <Icon name={customised ? 'edit' : 'info'} size={13} />
                  <span>
                    {customised
                      ? stale
                        ? 'Customised for this report. The college’s report settings have changed since — reset to use them.'
                        : 'Customised for this report — other reports keep the college’s settings.'
                      : 'Following the college’s report settings. Change anything here to customise this report only.'}
                  </span>
                  <span className="flex-1" />
                  {customised && <Button size="sm" variant="ghost" icon="history" onClick={resetToCollege}>Reset to college settings</Button>}
                  {customised && settings.data.canEdit && <Button size="sm" loading={promoting} onClick={() => void makeDefault()}>Make this the college default</Button>}
                  {!customised && settings.data.canEdit && <Link href="/settings/reports" className={styles.panelLink}>Edit college settings</Link>}
                </div>
                <div className={rs.propsPane} aria-label="Properties">
                  <Properties
                    t={working}
                    sel={sel}
                    settings={settings.data}
                    errors={{}}
                    initials={data.college.initials}
                    logos={logos}
                    report={{ title: layout.title, placeholder: spec.layout.title, onTitle: (v) => updateLayout({ ...layout, title: v }) }}
                    onChange={edit}
                    onSelect={setSel}
                  />
                </div>
              </>
            )}
            <div className={styles.toolbar}>
              <button type="button" className={styles.tool} aria-label="Previous page" disabled={current <= 0} onClick={() => goTo(current - 1)}><Icon name="chevLeft" size={14} /></button>
              <span className={styles.pageInfo}>{current + 1} / {pageCount}</span>
              <button type="button" className={styles.tool} aria-label="Next page" disabled={current >= pageCount - 1} onClick={() => goTo(current + 1)}><Icon name="chevRight" size={14} /></button>
              <span className={styles.sep} />
              <button type="button" className={cx(styles.tool, zoom === null && styles.toolOn)} onClick={() => setZoom(null)}><Icon name="external" size={12} />Fit</button>
              <button type="button" className={styles.tool} aria-label="Zoom out" onClick={() => setZoom(Math.max(0.3, Math.round((scale - 0.1) * 10) / 10))}>−</button>
              <span className={styles.zoomValue}>{Math.round(scale * 100)}%</span>
              <button type="button" className={styles.tool} aria-label="Zoom in" onClick={() => setZoom(Math.min(2, Math.round((scale + 0.1) * 10) / 10))}>+</button>
              <span className={styles.hint}>{ctx?.template.page.orientation === 'portrait' ? 'A4 portrait' : 'A4 landscape'} · Ctrl + P prints these pages</span>
            </div>
            <div ref={canvas} className={cx(styles.canvas, mode === 'layout' && styles.canvasPick)} onScroll={onScroll} onClick={(e) => pick(e.target as HTMLElement)}>
              {working && ctx && <LogoDesigner t={working} sel={mode === 'layout' ? sel : { type: 'page' }} scale={scale} canvasRef={canvas} sheetsRef={sheets} onSelect={select} onChange={edit} />}
              {highlight && <style>{`.${styles.pages} ${highlight} { outline: 2px solid var(--color-accent); outline-offset: 2px; border-radius: 2px; }`}</style>}
              {settings.isError ? (
                <ErrorState message={(settings.error as Error).message} onRetry={() => settings.refetch()} />
              ) : ctx ? (
                <Pages ctx={ctx} data={data} spec={spec} fieldsAll={fields} scale={scale} onPages={setPageCount} sheetsRef={sheets} measureRef={measure} />
              ) : (
                <div className={styles.pages}><Skeleton w={size.w * fit} h={size.h * fit} className="rounded-2!" /></div>
              )}
            </div>
          </section>
        </div>

        <footer className={styles.bottom}>
          <span className={styles.stats}>{data.counts} · {pageCount} {pageCount === 1 ? 'page' : 'pages'} · {fields.length} columns</span>
          <span className="flex-1" />
          <Button variant="ghost" onClick={onClose}>Close</Button>
          <Popover
            label="Export"
            role="menu"
            align="right"
            width={220}
            trigger={({ open: menuOpen, toggle, ref }) => (
              <Button ref={ref} icon="download" iconRight="chevDown" loading={busy} disabled={!ctx} aria-haspopup="menu" aria-expanded={menuOpen} onClick={toggle}>Export</Button>
            )}
          >
            {(close) => (
              <div className="p-1">
                <MenuLabel>With these columns and layout</MenuLabel>
                <MenuItem icon="file" hint=".pdf" onClick={() => (close(), void pdf())}>PDF document</MenuItem>
                <MenuItem icon="download" hint=".xlsx" onClick={() => (close(), void excel())}>Excel workbook</MenuItem>
              </div>
            )}
          </Popover>
          <Button variant="primary" icon="file" disabled={!ctx} onClick={print}>Print</Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
