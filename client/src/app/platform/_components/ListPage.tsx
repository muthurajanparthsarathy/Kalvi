'use client';

/**
 * The frame of the platform's list pages — Subscriptions, Invoices, Support sessions, Platform audit, Team & access: the
 * crumb bar, the title, a row of numbers (label and number only), then the page. `ReportAction` is the Report button:
 * it builds the page's report (every row the filters match) and opens it in the shared Preview & print — letterhead,
 * Fields, Layout, Excel, PDF and Print, as every Kalvi report has them.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { PageBar } from '@/components/shell/PageBar';
import type { ReportData, ReportSpec } from '@/components/reports/model';
import { PrintPreview } from '@/components/reports/PrintPreview';
import { Button, useToast } from '@/components/ui';

export function ListPage({ title, meta, actions, tiles, children }: { title: string; meta?: ReactNode; actions?: ReactNode; tiles?: Array<[string, ReactNode]>; children: ReactNode }) {
  return (
    <>
      <PageBar platform crumbs={[title]} meta={meta} actions={actions} />
      <div className="w-full max-w-[1400px] px-8 py-7 max-[900px]:px-4">
        <h1 className="pb-5 text-22 font-semibold leading-7 tracking-[-.012em]">{title}</h1>
        {tiles && (
          <div className="mb-5 grid grid-cols-4 gap-3 max-[900px]:grid-cols-2">
            {tiles.map(([label, value]) => (
              <div key={label} className="rounded-12 border border-card bg-white px-4 py-3">
                <div className="text-125 text-ink-3">{label}</div>
                <div className="num mt-1 text-22 font-semibold leading-7">{value}</div>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-3">{children}</div>
      </div>
    </>
  );
}

/** A search that waits for typing to stop. */
export function useDebounced(value: string, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** The filters in words for a report's heading, e.g. "Status: Overdue · FY 2026-27". */
export const filtersLine = (parts: Array<string | false | null | undefined | 0>) => parts.filter(Boolean).join(' · ');

/** The Report button: builds the report when clicked, then opens it in Preview & print. */
export function ReportAction({ build, disabled }: { build: () => Promise<{ spec: ReportSpec; data: ReportData }>; disabled?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [print, setPrint] = useState<{ spec: ReportSpec; data: ReportData } | null>(null);
  const open = async () => {
    setBusy(true);
    try {
      setPrint(await build());
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button icon="file" loading={busy} disabled={disabled} onClick={() => void open()} className="h-9! shrink-0">
        Report
      </Button>
      {print && <PrintPreview open onClose={() => setPrint(null)} data={print.data} spec={print.spec} />}
    </>
  );
}
