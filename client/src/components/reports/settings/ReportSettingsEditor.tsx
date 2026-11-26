'use client';

/**
 * Institution → Settings → Report settings: one template for every report in the college.
 * Left: the parts of the page, grouped (Page, Header, Body, Footer, Not shown) — select one, or drag blocks to move
 * them. Top: the selected part's properties. Below: a live A4 preview of a sample report (click a block to select
 * it). Nothing changes for reports until Save; the server validates again and saves for everyone.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Dialog, ErrorState, Notice, Skeleton, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';
import { LogoDesigner } from '../LogoDesigner';
import { Pages } from '../Pages';
import { A4, SHEET_CSS } from '../printSheet';
import { defaultLayout, effectiveTemplate, REPORT_SETTINGS_KEY, sheetContext, useReportSettings, type ReportSettings, type ReportTemplate } from '../template';
import { Outline, type Selection } from './Outline';
import { useLogoActions, withoutLogo } from './useLogoActions';
import { fromServer, locate, validate } from './validate';
import { Properties } from './Properties';
import { SAMPLE_SPEC, sampleData } from './sample';
import s from './settings.module.css';


export function ReportSettingsEditor() {
  const q = useReportSettings();
  const { data: me } = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<ReportTemplate | null>(null);
  const [sel, setSel] = useState<Selection>({ type: 'block', id: 'college' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [fit, setFit] = useState(0.6);
  const [zoom, setZoom] = useState<number | null>(null);
  const [pageCount, setPageCount] = useState(1);
  const [current, setCurrent] = useState(0);
  const canvas = useRef<HTMLDivElement>(null);
  const sheets = useRef<HTMLDivElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  const settings = q.data;
  // Removing a library logo repoints anything in the draft that used it.
  const logos = useLogoActions(!!settings?.canEdit, (id) => setDraft((d) => (d ? withoutLogo(d, id) : d)));
  useEffect(() => {
    if (settings && !draft) setDraft(settings.template);
  }, [settings, draft]);
  const t = draft ?? settings?.template ?? null;
  const dirty = !!(t && settings && JSON.stringify(t) !== JSON.stringify(settings.template));

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // The preview fits the stage's width.
  const orientation = t?.page.orientation ?? 'landscape';
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const update = () => setFit(Math.max(0.3, Math.min(1.2, Math.floor(((el.clientWidth - 48) / A4[orientation].w) * 100) / 100)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [orientation, settings]);
  const scale = zoom ?? fit;

  const data = useMemo(() => (settings ? sampleData({ name: settings.college.name, initials: me?.college?.initials ?? settings.college.shortName.slice(0, 2).toUpperCase(), brandColor: settings.college.brandColor, code: settings.college.code }) : null), [settings, me]);
  const ctx = useMemo(() => {
    if (!settings || !t || !data) return null;
    return sheetContext({ ...settings, template: t }, effectiveTemplate(t, defaultLayout(SAMPLE_SPEC.layout), SAMPLE_SPEC.layout), data, SAMPLE_SPEC.layout.title);
  }, [settings, t, data]);

  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />;
  if (!settings || !t || !ctx || !data) {
    return (
      <>
        <PageBar crumbs={['Settings', 'Report settings']} />
        <div className={s.layout} aria-busy="true" aria-label="Loading report settings">
          <div className={s.outline}><div className="flex flex-col gap-2 p-3">{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} h={28} />)}</div></div>
          <div className={s.main}><Skeleton h={120} className="m-5 rounded-10!" /></div>
        </div>
      </>
    );
  }

  const canEdit = settings.canEdit;
  // Problems already shown clear as they're fixed; new ones wait for the next Save.
  const change = (next: ReportTemplate) => {
    if (!canEdit) return;
    setDraft(next);
    if (Object.keys(errors).length) {
      const now = validate(next, settings);
      setErrors(Object.fromEntries(Object.entries(now).filter(([k]) => k in errors)));
    }
  };
  const jump = (errs: Record<string, string>) => {
    const key = Object.keys(errs)[0];
    if (!key) return;
    const at = locate(key, t);
    setSel(at.sel);
    setTimeout(() => {
      const el = document.getElementById(at.field);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el?.focus({ preventScroll: true });
    }, 80);
  };
  const save = async () => {
    const errs = validate(t, settings);
    setErrors(errs);
    const n = Object.keys(errs).length;
    if (n) {
      toast({ message: `${n === 1 ? 'One thing needs' : `${n} things need`} attention before saving`, tone: 'error' });
      jump(errs);
      return;
    }
    setSaving(true);
    try {
      const res = await api.put<ReportSettings>('/college/report-settings', t);
      qc.setQueryData(REPORT_SETTINGS_KEY, res);
      setDraft(res.template);
      toast({ message: 'Report settings saved — every report now follows them' });
    } catch (e) {
      const fe = e instanceof ApiError ? fromServer(e.fieldErrors, t) : {};
      if (Object.keys(fe).length) {
        setErrors(fe);
        jump(fe);
      }
      toast({ message: (e as Error).message, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };
  // Preview: click a block (or the table, or the header) to select it.
  const pick = (target: HTMLElement) => {
    const b = target.closest<HTMLElement>('[data-b]')?.dataset.b;
    if (b) return setSel({ type: 'block', id: b });
    if (target.closest('.rp-table')) return setSel({ type: 'table' });
    if (target.closest('.rp-header')) return setSel({ type: 'header' });
  };
  const goTo = (i: number) => (sheets.current?.children[Math.max(0, Math.min(pageCount - 1, i))] as HTMLElement | undefined)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const onScroll = () => {
    const box = canvas.current?.getBoundingClientRect();
    if (!box || !sheets.current) return;
    let at = 0;
    Array.from(sheets.current.children).forEach((x, i) => {
      if (x.getBoundingClientRect().top <= box.top + box.height / 3) at = i;
    });
    setCurrent(at);
  };
  const highlight = sel.type === 'block' ? `[data-b="${sel.id}"]` : sel.type === 'table' ? '.rp-table' : sel.type === 'header' ? '.rp-header' : null;
  const errCount = Object.keys(errors).length;

  return (
    <>
      <style>{SHEET_CSS}</style>
      <PageBar
        crumbs={['Settings', 'Report settings']}
        actions={
          <>
            <span className={cx(s.saveState, dirty && s.saveStateDirty, errCount > 0 && s.saveStateError)}>
              <Icon name={errCount ? 'warn' : dirty ? 'edit' : 'check'} size={12} />
              {errCount ? `${errCount} to fix` : dirty ? 'Unsaved changes' : 'All changes saved'}
            </span>
            {canEdit && <Button size="sm" variant="ghost" icon="history" onClick={() => setConfirmReset(true)}>Restore defaults</Button>}
            <Button size="sm" disabled={!dirty || saving} onClick={() => (setDraft(settings.template), setErrors({}))}>Discard</Button>
            <Button size="sm" variant="primary" icon="check" loading={saving} disabled={!canEdit || !dirty} onClick={() => void save()} className={dirty && canEdit ? 'save-due' : undefined}>Save changes</Button>
          </>
        }
      />
      {!canEdit && <Notice tone="info" className="mx-5 mt-3">Only people who manage the college’s settings can change these. You can look around and see the preview.</Notice>}
      <div className={s.layout}>
        <Outline t={t} sel={sel} errors={errors} readOnly={!canEdit} maxLogos={settings.limits.logoBlocks} onSelect={setSel} onChange={change} />
        <div className={s.main}>
          <fieldset className={s.propsPane} aria-label="Properties" disabled={!canEdit}>
            <Properties t={t} sel={sel} settings={settings} errors={errors} initials={me?.college?.initials ?? 'MC'} logos={logos} onChange={change} onSelect={setSel} />
          </fieldset>
          <section className={s.stage} aria-label="Live preview">
            <div className={s.stageBar}>
              <span className={s.stageTitle}>Live preview</span>
              <span className={s.stageHint}>A sample report · click a part to select it · drag a logo anywhere</span>
              <span className="flex-1" />
              <button type="button" className={s.tool} aria-label="Previous page" disabled={current <= 0} onClick={() => goTo(current - 1)}><Icon name="chevLeft" size={14} /></button>
              <span className={s.toolValue}>{current + 1} / {pageCount}</span>
              <button type="button" className={s.tool} aria-label="Next page" disabled={current >= pageCount - 1} onClick={() => goTo(current + 1)}><Icon name="chevRight" size={14} /></button>
              <span className={s.toolSep} />
              <button type="button" className={cx(s.tool, zoom === null && s.toolOn)} onClick={() => setZoom(null)}>Fit</button>
              <button type="button" className={s.tool} aria-label="Zoom out" onClick={() => setZoom(Math.max(0.3, Math.round((scale - 0.1) * 10) / 10))}>−</button>
              <span className={s.toolValue}>{Math.round(scale * 100)}%</span>
              <button type="button" className={s.tool} aria-label="Zoom in" onClick={() => setZoom(Math.min(2, Math.round((scale + 0.1) * 10) / 10))}>+</button>
            </div>
            <div ref={canvas} className={s.canvas} onScroll={onScroll} onClick={(e) => pick(e.target as HTMLElement)}>
              {highlight && <style>{`.${s.previewPages} ${highlight} { outline: 2px solid var(--color-accent); outline-offset: 2px; border-radius: 2px; }`}</style>}
              <LogoDesigner t={t} sel={sel} scale={scale} canvasRef={canvas} sheetsRef={sheets} disabled={!canEdit} onSelect={setSel} onChange={change} />
              <Pages ctx={ctx} data={data} spec={SAMPLE_SPEC} fieldsAll={SAMPLE_SPEC.fields} scale={scale} onPages={setPageCount} sheetsRef={sheets} measureRef={measure} className={s.previewPages} />
            </div>
          </section>
        </div>
      </div>

      <Dialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Restore the default layout?"
        description="Every block, option and signer goes back to how Kalvi ships. Nothing changes for reports until you save."
        footer={
          <>
            <Button onClick={() => setConfirmReset(false)}>Keep mine</Button>
            <Button variant="primary" icon="history" onClick={() => (change(settings.defaults), setSel({ type: 'block', id: 'college' }), setConfirmReset(false))}>Restore defaults</Button>
          </>
        }
      />
    </>
  );
}
