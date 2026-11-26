/**
 * Styles for printable report pages. One string serves the on-screen preview and the print window, so what is
 * previewed is exactly what prints. Pages are A4 at 96 dpi (794 × 1123 px), which maps 1:1 onto the paper.
 */
export const A4 = { portrait: { w: 794, h: 1123 }, landscape: { w: 1123, h: 794 } } as const;
export const SHEET_CSS = `
.rp-sheet { --rp-accent: #1f3b6e; position: relative; display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden; background: #fff; color: #17181b;
  font: 10.5px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.rp-sheet *, .rp-sheet *::before, .rp-sheet *::after { box-sizing: border-box; }
.rp-sheet > * { position: relative; z-index: 1; }

/* Header, footer and the runs of blocks in them */
.rp-header { padding-bottom: 10px; }
.rp-footer { margin-top: 8px; color: #8a8e95; }
.rp-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 2.2fr) minmax(0, 1fr); align-items: center; gap: 12px; }
.rp-col { min-width: 0; }
.rp-col-left { text-align: left; } .rp-col-center { text-align: center; } .rp-col-right { text-align: right; }
.rp-stack { display: flex; min-width: 0; flex-direction: column; gap: 3px; }
.rp-band { margin-top: 8px; }
.rp-footer .rp-band { margin: 0 0 6px; }
.rp-before { padding-bottom: 10px; gap: 4px; }
.rp-after { padding-top: 6px; }
.rp-t { overflow-wrap: anywhere; line-height: 1.35; }
.rp-t-title { font-size: 1.5em; font-weight: 700; letter-spacing: -.01em; line-height: 1.2; }
.rp-t-heading { font-size: 1.45em; font-weight: 700; letter-spacing: -.015em; line-height: 1.2; }
.rp-t-body { font-size: 1em; }
.rp-t-small { font-size: .9em; }
.rp-tone-ink { color: #17181b; } .rp-tone-muted { color: #6b6f76; } .rp-tone-accent { color: var(--rp-accent); }
.rp-logo-box { display: flex; }
.rp-logo { display: flex; flex-shrink: 0; align-items: center; justify-content: center; border-radius: 10px; color: #fff; font-weight: 700; letter-spacing: .02em; }
.rp-logo-img { display: block; object-fit: contain; }
.rp-logo-end { display: flex; }
/* Logos dragged anywhere on the page sit over it at their spot. */
.rp-sheet > .rp-free { position: absolute !important; z-index: 3 !important; display: flex; }
.rp-div { width: 100%; }
.rp-div-accent { height: 3px; border-radius: 2px; background: var(--rp-accent); }
.rp-div-accent i { display: block; height: 1px; transform: translateY(5px); background: #e2e0db; }
.rp-div-accent { margin-bottom: 3px; }
.rp-div-hairline { height: 1px; background: #e2e0db; }
.rp-div-double { height: 4px; border-top: 1.5px solid #17181b; border-bottom: .5px solid #17181b; }
.rp-kpis { display: flex; gap: 6px; padding-top: 6px; }
.rp-kpi { flex: 1; min-width: 0; padding: 6px 9px; border: 1px solid #e2e0db; border-radius: 6px; text-align: left; }
.rp-kpi b { display: block; font-size: 1.35em; font-weight: 700; line-height: 1.2; }
.rp-kpi span { display: block; overflow: hidden; color: #6b6f76; font-size: .78em; text-overflow: ellipsis; white-space: nowrap; }
.rp-signs { display: flex; gap: 24px; padding-top: 34px; }
.rp-signs-right { justify-content: flex-end; } .rp-signs-left { justify-content: flex-start; } .rp-signs-spread { justify-content: space-between; }
.rp-footer .rp-signs { padding-top: 20px; }
.rp-signer { width: 170px; padding-top: 5px; border-top: 1px solid #8a8e95; color: #6b6f76; font-size: .9em; line-height: 1.35; text-align: center; }
.rp-signer b { display: block; color: #17181b; font-weight: 600; }

/* Table */
.rp-body { position: relative; flex: 1; min-height: 0; }
.rp-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.rp-table th { overflow: hidden; padding: 5px 7px; border: 1px solid #d9d7d1; background: #f2f1ee; font-size: .92em; font-weight: 600; text-align: left; text-overflow: ellipsis; white-space: nowrap; }
.rp-table td { padding: 5px 7px; border: 1px solid #e2e0db; vertical-align: middle; overflow-wrap: anywhere; }
.rp-roomy .rp-table th, .rp-roomy .rp-table td { padding: 7px 9px; }
.rp-lines-rows .rp-table th, .rp-lines-rows .rp-table td { border-right: 0; border-left: 0; }
.rp-nofill .rp-table th { border-top: 0; border-right: 0; border-left: 0; border-bottom: 1.5px solid #17181b; background: transparent; }
.rp-table .rp-num { text-align: right; font-variant-numeric: tabular-nums; }
/* A value merged down its group sits in the middle of it. */
.rp-table td[rowspan] { text-align: center; }
/* A column that asked for its own width keeps its whole heading — it wraps inside the room it was given. */
.rp-table th.rp-wrap { overflow-wrap: anywhere; white-space: normal; }
.rp-table .rp-sno { color: #8a8e95; text-align: center; }
.rp-shade > tr > td, .rp-shade-rows .rp-table tbody > tr:nth-child(even) > td { background: #fafaf8; }
.rp-grouprow td { background: #f2f1ee; font-weight: 600; }
.rp-shade > .rp-grouprow > td { background: #eceae5; }
.rp-grouprow small { margin-left: 8px; color: #6b6f76; font-size: .9em; font-weight: 400; }
.rp-subtotal td { color: #6b6f76; font-size: .92em; text-align: right; }
.rp-table th.rp-headgroup { text-align: center; }
.rp-table tbody > tr.rp-total > td, .rp-shade-rows .rp-table tbody > tr.rp-total > td { background: #f2f1ee; font-weight: 700; }
.rp-company { font-weight: 600; }
.rp-contd { display: block; color: #8a8e95; font-size: .85em; font-weight: 400; }
.rp-none { color: #a3a6ac; }
.rp-st::before { content: ''; display: inline-block; width: 6px; height: 6px; margin-right: 5px; border-radius: 50%; background: currentColor; vertical-align: 1px; }
.rp-st-UPCOMING { color: #1d5d52; } .rp-st-ONGOING { color: #2f7a4d; } .rp-st-COMPLETED { color: #6b6f76; }
.rp-st-FINAL_SELECTED { color: #2f7a4d; } .rp-st-IN_PROGRESS { color: #1d5d52; } .rp-st-NOT_SELECTED { color: #b42318; } .rp-st-NOT_ATTENDED { color: #8a5200; } .rp-st-NOT_PARTICIPATED { color: #6b6f76; }
.rp-st-ACTIVE { color: #2f7a4d; } .rp-st-INVITED { color: #b26b00; } .rp-st-NOT_INVITED { color: #6b6f76; } .rp-st-BOUNCED { color: #b42318; } .rp-st-DISABLED { color: #a3a6ac; }
.rp-st-BOOKED, .rp-st-APPROVED, .rp-st-CONFIRMED { color: #1d5d52; } .rp-st-PENDING { color: #b26b00; } .rp-st-REJECTED { color: #b42318; } .rp-st-CANCELLED, .rp-st-EXPIRED, .rp-st-DECLINED { color: #a3a6ac; } .rp-st-ASKING { color: #5b3f8c; }
.rp-empty { padding: 36px 0; color: #6b6f76; text-align: center; }
.rp-watermark { position: absolute !important; inset: 0; z-index: 0 !important; display: flex; align-items: center; justify-content: center; pointer-events: none; }
.rp-watermark span { font-weight: 800; letter-spacing: .08em; white-space: nowrap; }
`;

/** Standalone document for the print window: each sheet becomes one physical page. */
export const printDocument = (sheetsHtml: string, title: string, orientation: 'portrait' | 'landscape') => `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/[<&]/g, '')}</title><style>
@page { size: A4 ${orientation}; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
${SHEET_CSS}
.rp-sheet { box-shadow: none !important; margin: 0 !important; break-after: page; page-break-after: always; }
.rp-sheet:last-child { break-after: auto; page-break-after: auto; }
</style></head><body>${sheetsHtml}</body></html>`;
