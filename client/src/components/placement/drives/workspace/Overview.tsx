'use client';

/**
 * Overview: funnel tiles (each opens the matching candidates), drive details, about + JD and the round timeline on
 * the left (scrolls); eligibility and the evaluation breakdown on the right (fixed).
 */
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { useToast } from '@/components/ui';
import { StatTile, StatTiles } from '@/components/placement/StatTile';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import type { Candidate, DriveDetail } from '@/lib/placementDrives';
import type { WorkspaceTab } from './shared';
import styles from './workspace.module.css';

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);
const pct = (part: number, whole: number) => `${Math.round(share(part, whole) * 100)}%`;
const daysBetween = (from: string, until: string) => Math.round((Date.parse(until) - Date.parse(from)) / 864e5) + 1;
const rise = (i: number): CSSProperties => ({ animationDelay: `${120 + i * 60}ms` });

function SectionHead({ icon, title, count, action }: { icon: IconName; title: string; count?: number; action?: React.ReactNode }) {
  return (
    <div className={styles.secHead}>
      <span className={styles.secIcon}><Icon name={icon} size={13} /></span>
      <h2>{title}</h2>
      {count !== undefined && <span className={styles.secCount}>{fmt.int(count)}</span>}
      {action}
    </div>
  );
}

export function Overview({ d, candidates, onOpen, onEdit }: { d: DriveDetail; candidates?: Candidate[]; onOpen: (tab: WorkspaceTab, preset?: string) => void; onEdit: (step: number) => void }) {
  const toast = useToast();
  const c = d.counts;
  const selected = candidates?.filter((x) => x.outcome === 'FINAL_SELECTED').length;
  const days = d.heldFrom && d.heldUntil ? daysBetween(d.heldFrom, d.heldUntil) : 0;
  const openJd = async () => {
    const w = window.open('about:blank', '_blank');
    try {
      const r = await api.get<{ url: string }>(`/placement/drives/${d.id}/jd`);
      if (w) w.location.href = r.url;
    } catch (e) {
      w?.close();
      toast({ message: (e as Error).message, tone: 'error' });
    }
  };
  // Two columns, so the whole panel fits without scrolling on short screens.
  // Evaluated is a count; the others open their list (Ineligible / Unable to assess in Eligible's not-eligible view).
  const legend: Array<{ label: string; hint: string; value: number; color: string; preset?: string; tab?: WorkspaceTab }> = [
    { label: 'Evaluated', hint: 'Every evaluated student', value: c.evaluated, color: 'var(--color-ink-5)' },
    { label: 'Eligible', hint: 'Eligible students', value: c.eligible, color: 'var(--color-ok)', preset: 'eligible' },
    { label: 'Ineligible', hint: 'Ineligible students', value: c.ineligible, color: 'var(--color-danger)', preset: 'ineligible' },
    { label: 'Unable to assess', hint: 'Students with missing marks', value: c.unable, color: 'var(--color-warn)', preset: 'unable' },
    { label: 'Finalized', hint: 'Students sent the drive mail', value: c.finalized, color: 'var(--color-accent)', tab: 'finalized' },
    { label: 'Declined', hint: 'Students who declined the invitation', value: c.declined, color: 'var(--color-ink-5)', preset: 'declined', tab: 'finalized' },
    { label: 'Rejected', hint: 'Students the cell rejected', value: c.rejected, color: 'var(--color-danger)', preset: 'rejected', tab: 'finalized' },
    { label: 'Flagged', hint: 'Students flagged for review', value: c.flagged, color: 'var(--color-warn)', preset: 'flagged', tab: 'finalized' },
  ];

  return (
    <div className={styles.split}>
      <div className={styles.splitMain}>
        <div className={styles.content}>
          <StatTiles label="Drive funnel" className={styles.tiles}>
            <StatTile index={0} label="Eligible" tone="orange" icon="user" value={c.eligible} ratio={share(c.eligible, c.evaluated)} ratioLabel={`${pct(c.eligible, c.evaluated)} of ${fmt.int(c.evaluated)} evaluated students are eligible`} onClick={() => onOpen('candidates', 'eligible')} />
            <StatTile index={1} label="Accepted" tone="teal" icon="mail" value={c.accepted} ratio={share(c.accepted, c.finalized)} ratioLabel={`${pct(c.accepted, c.finalized)} of finalized students accepted`} onClick={() => onOpen('finalized', 'accepted')} />
            <StatTile index={2} label="Approved" tone="green" icon="check" value={c.approved} ratio={share(c.approved, c.accepted)} ratioLabel={`${pct(c.approved, c.accepted)} of accepted students are approved`} onClick={() => onOpen('finalized', 'approved')} />
            <StatTile index={3} label="Final selected" tone="indigo" icon="sparkle" value={selected} ratio={selected === undefined ? undefined : share(selected, c.approved)} ratioLabel={`${pct(selected ?? 0, c.approved)} of approved students were selected`} onClick={() => onOpen('view', 'selected')} />
          </StatTiles>

          <div className={styles.main}>
            <section className={styles.section} style={rise(0)} aria-label="Drive details">
              <SectionHead icon="bag" title="Drive details" action={d.can.edit && d.hub ? <button type="button" onClick={() => onEdit(1)} className={styles.secAction}>Edit drive</button> : undefined} />
              <dl className={styles.facts}>
                <div className={styles.fact}><dt>Drive ID</dt><dd><code>{d.code}</code></dd></div>
                <div className={styles.fact}><dt>Dates</dt><dd>{d.duration}{days > 1 && <small>{days} days</small>}</dd></div>
                <div className={styles.fact}><dt>Location</dt><dd>{d.location || <span className={styles.none}>Not set</span>}</dd></div>
                <div className={styles.fact}><dt>Mode · type</dt><dd>{[d.mode, d.type].filter(Boolean).join(' · ') || <span className={styles.none}>Not set</span>}</dd></div>
                <div className={styles.fact}>
                  <dt>Target count</dt>
                  <dd>
                    {d.targetCount ? fmt.int(d.targetCount) : <span className={styles.none}>Not set</span>}
                    {d.targetCount ? <small>{c.eligible >= d.targetCount ? 'met' : `${fmt.int(d.targetCount - c.eligible)} short`}</small> : null}
                  </dd>
                </div>
                <div className={styles.fact}><dt>Added on</dt><dd>{fmt.date(d.createdAt)}</dd></div>
                <div className={cx(styles.fact, 'col-span-full')}>
                  <dt>Job roles</dt>
                  <dd>{d.roles.length ? <span className={styles.chips}>{d.roles.map((r) => <span key={r} className={styles.chip}>{r}</span>)}</span> : <span className={styles.none}>Not set</span>}</dd>
                </div>
              </dl>
            </section>

            <section className={styles.section} style={rise(1)} aria-label="About">
              <SectionHead icon="info" title={`About ${d.company}`} action={d.companyId ? <Link href={`/placement/companies/${d.companyId}`} className={styles.secAction}>Company profile</Link> : undefined} />
              {d.about ? <p className={styles.about}>{d.about}</p> : <p className={styles.muted}>No description added.</p>}
              {d.hasJd && (
                <button type="button" onClick={() => void openJd()} className={styles.file} title="Open the job description">
                  <span className={styles.pdfTile} aria-hidden="true">PDF</span>
                  <span className={styles.fileText}><b>{d.jdName ?? 'Job description'}</b><span>Job description · opens in a new tab</span></span>
                  <Icon name="external" size={13} />
                </button>
              )}
            </section>

            <section className={styles.section} style={rise(2)} aria-label="Selection rounds">
              <SectionHead icon="history" title="Selection rounds" count={d.rounds.length} action={<button type="button" onClick={() => onOpen('schedule')} className={styles.secAction}>Round schedule</button>} />
              {d.rounds.length ? (
                <ol className={styles.rounds}>
                  {d.rounds.map((r) => {
                    const s = r.schedule;
                    const published = !!r.resultsPublishedAt;
                    return (
                      <li key={r.no} className={styles.round}>
                        <span className={cx(styles.roundNo, published && styles.roundNoDone)} title={published ? 'Results published' : undefined}>{published ? <Icon name="check" size={12} strokeWidth={3} /> : r.no}</span>
                        <span className={styles.roundText}>
                          <b>{r.name}</b>
                          <span>{[r.description, r.duration].filter(Boolean).join(' · ')}</span>
                        </span>
                        <span className={styles.roundWhen}>
                          {s.status === 'SCHEDULED' ? (
                            <>
                              <span>{fmt.date(s.date)}, {fmt.clockRange(s.startTime, s.endTime)}</span>
                              <small title={s.venue || s.link}>{[s.mode, s.venue || s.link].filter(Boolean).join(' · ')}</small>
                            </>
                          ) : (
                            <span className={styles.none}>Not scheduled</span>
                          )}
                          {published && <small className="text-ok!">Results published</small>}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              ) : (
                <p className={styles.muted}>No rounds yet.</p>
              )}
            </section>
          </div>
        </div>
      </div>

      <aside className={styles.side} aria-label="Eligibility">
        <div className={styles.sideBody}>
          <section className={styles.railSection}>
            <SectionHead
              icon="filter"
              title="Eligibility"
              action={
                <>
                  <span className={styles.tag}>v{d.criteriaVersion}</span>
                  {d.can.edit && d.hub && <button type="button" onClick={() => onEdit(2)} className={styles.secAction}>Edit</button>}
                </>
              }
            />
            <ul className={styles.criteria}>
              {d.criteriaLines.map((line) => (
                <li key={line}><Icon name="check" size={13} />{line}</li>
              ))}
              {!d.criteriaLines.length && <li className={styles.muted}>Open to every approved student.</li>}
            </ul>
          </section>
          <section className={styles.railSection}>
            <SectionHead icon="chart" title="Evaluation" />
            <div className={styles.bar} aria-hidden="true">
              <span style={{ width: pct(c.eligible, c.evaluated), background: 'var(--color-ok)' }} />
              <span style={{ width: pct(c.unable, c.evaluated), background: 'var(--color-warn)' }} />
              <span style={{ width: pct(c.ineligible, c.evaluated), background: 'rgb(180 35 24 / .55)' }} />
            </div>
            <div className={styles.legend}>
              {legend.map((row) => {
                const body = (
                  <>
                    <i className={styles.dot} style={{ background: row.color }} />
                    <span className={styles.legendLabel}>{row.label}</span>
                    <b>{fmt.int(row.value)}</b>
                  </>
                );
                return row.preset || row.tab ? (
                  <button key={row.label} type="button" className={styles.legendRow} onClick={() => onOpen(row.tab ?? 'candidates', row.preset)} title={`Show: ${row.hint.toLowerCase()}`}>{body}</button>
                ) : (
                  <span key={row.label} className={styles.legendRow} title={row.hint}>{body}</span>
                );
              })}
            </div>
            {d.targetCount ? (
              <p className={cx(styles.target, c.eligible >= d.targetCount ? styles.targetOk : styles.targetWarn)}>
                {c.eligible >= d.targetCount ? `Target of ${fmt.int(d.targetCount)} met — ${fmt.int(c.eligible)} eligible.` : `${fmt.int(c.eligible)} eligible against a target of ${fmt.int(d.targetCount)} — ${fmt.int(d.targetCount - c.eligible)} short.`}
              </p>
            ) : null}
          </section>
        </div>
      </aside>
    </div>
  );
}
