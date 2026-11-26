'use client';

/** Round schedule: one row per round — when, how, where, who takes part — with Schedule / Reschedule. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button, Checkbox, Dialog, EmptyState, ErrorState, Field, Input, Segmented, Status, Textarea, TimeInput, useToast } from '@/components/ui';
import { ReportButton } from '@/components/placement/hub/Report';
import { RowMenu, RowMenuButton, RowMenuSeparator } from '@/components/placement/ListControls';
import { api, ApiError } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Catalog } from '@/lib/placementHub';
import type { DriveDetail, Schedule } from '@/lib/placementDrives';
import { invalidateDrive, Showing, TableLoading, type WorkspaceTab } from './shared';
import styles from './workspace.module.css';

type RoundRow = DriveDetail['rounds'][number] & { participants: number };
type Rounds = { rounds: RoundRow[]; notified?: number };
const NOT_SCHEDULED: Schedule = { date: '', startTime: '', endTime: '', mode: '', venue: '', link: '', instructions: '', status: 'NOT_SCHEDULED', notifiedAt: null };
const isOnline = (mode: string) => /online/i.test(mode);

export function RoundSchedule({ d, onOpen }: { d: DriveDetail; onOpen: (tab: WorkspaceTab, preset?: string) => void }) {
  const toast = useToast();
  const q = useQuery({ queryKey: ['placement', 'drives', 'rounds', d.id], queryFn: () => api.get<Rounds>(`/placement/drives/${d.id}/rounds`) });
  const [edit, setEdit] = useState<RoundRow | null>(null);
  const rs = (q.data?.rounds ?? []).map((r) => ({ ...r, schedule: r.schedule ?? NOT_SCHEDULED }));
  const scheduled = rs.filter((r) => r.schedule.status === 'SCHEDULED').length;
  const published = rs.filter((r) => r.resultsPublishedAt).length;
  const copy = (value: string) =>
    navigator.clipboard.writeText(value).then(
      () => toast({ message: 'Copied' }),
      () => toast({ message: `Couldn’t copy — ${value}`, tone: 'error' }),
    );

  return (
    <div className={styles.content}>
      <div className={styles.toolbar}>
        <p className={styles.hint}><Icon name="info" size={13} />Round 1 takes the accepted students the cell approved; each later round takes the students selected in the round before.</p>
        <div className={styles.actions}>
          <ReportButton
            title={`Round schedule — ${d.company}`}
            subtitle={d.code}
            rows={rs.map((r) => ({ 'Round number': r.no, 'Round name': r.name, Date: r.schedule.date ? fmt.date(r.schedule.date) : '', 'Start time': fmt.clock(r.schedule.startTime), 'End time': fmt.clock(r.schedule.endTime) || r.duration, Mode: r.schedule.mode, 'Venue / link': r.schedule.venue || r.schedule.link, Participants: r.participants, Status: r.schedule.status === 'SCHEDULED' ? 'Scheduled' : 'Not scheduled' }))}
            disabled={!rs.length}
          />
        </div>
      </div>

      {q.data && rs.length > 0 && (
        <Showing
          badges={[
            { key: 'all', text: `${rs.length} round${rs.length === 1 ? '' : 's'}`, tone: 'plain' as const },
            ...(scheduled ? [{ key: 'on', text: `${scheduled} scheduled`, tone: 'ok' as const }] : []),
            ...(rs.length - scheduled ? [{ key: 'off', text: `${rs.length - scheduled} not scheduled`, tone: 'warn' as const }] : []),
            ...(published ? [{ key: 'pub', text: `Results published for ${published}`, tone: 'plain' as const }] : []),
          ]}
        />
      )}

      {q.isError ? (
        <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <TableLoading label="Loading rounds" rows={3} />
      ) : !rs.length ? (
        <EmptyState title="No rounds yet" className={styles.empty}>Add the selection rounds from Edit drive.</EmptyState>
      ) : (
        <div className={styles.scroll} role="region" aria-label="Round schedule table" tabIndex={0}>
          <table className={cx(styles.table, 'min-w-[1120px]!')}>
            <caption className="sr-only">Selection rounds with schedule and participants</caption>
            <colgroup>
              <col style={{ width: 64 }} />
              <col style={{ width: '20%' }} />
              <col style={{ width: 150 }} />
              <col style={{ width: 160 }} />
              <col style={{ width: '18%' }} />
              <col style={{ width: 104 }} />
              <col style={{ width: 140 }} />
              <col style={{ width: 150 }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">Round</th>
                <th scope="col">Name</th>
                <th scope="col">Date &amp; time</th>
                <th scope="col">Mode</th>
                <th scope="col">Venue / link</th>
                <th scope="col" className={styles.num}>Participants</th>
                <th scope="col">Status</th>
                <th scope="col" className={styles.center}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rs.map((r, i) => {
                const s = r.schedule;
                const on = s.status === 'SCHEDULED';
                const where = s.venue || s.link;
                return (
                  <tr key={r.no} className={styles.row} style={{ animationDelay: `${i * 30}ms` }}>
                    <td><span className={cx(styles.roundBadge, r.resultsPublishedAt && styles.roundBadgeDone)}>{r.no}</span></td>
                    <td>
                      <div className={styles.stack}>
                        <span className={styles.studentName}>{r.name}</span>
                        <span className={styles.sub} title={r.description}>{[r.description, r.duration].filter(Boolean).join(' · ')}</span>
                      </div>
                    </td>
                    <td>
                      {on ? (
                        <div className={styles.stack}>
                          <span className="num">{fmt.date(s.date)}</span>
                          <span className={cx(styles.sub, 'num')}>{s.endTime ? fmt.clockRange(s.startTime, s.endTime) : `${fmt.clock(s.startTime)} · ${r.duration}`}</span>
                        </div>
                      ) : (
                        <span className={styles.none}>Not set</span>
                      )}
                    </td>
                    <td>{s.mode ? <span className={cx(styles.mode, isOnline(s.mode) && styles.modeOnline)} title={s.mode}>{s.mode}</span> : <span className={styles.none}>—</span>}</td>
                    <td>
                      {where ? (
                        <span className={styles.place} title={where}>
                          <Icon name={s.link && !s.venue ? 'globe' : 'pin'} size={13} />
                          {s.link && !s.venue ? <a href={s.link} target="_blank" rel="noreferrer">{s.link.replace(/^https?:\/\//, '')}</a> : <span>{s.venue}</span>}
                        </span>
                      ) : (
                        <span className={styles.none}>—</span>
                      )}
                    </td>
                    <td className={styles.num}><b className="font-semibold text-ink">{fmt.int(r.participants)}</b></td>
                    <td>
                      <div className={styles.stack}>
                        <Status tone={on ? 'ok' : 'warn'}>{on ? 'Scheduled' : 'Not scheduled'}</Status>
                        {r.resultsPublishedAt ? <span className={styles.sub}>Results published</span> : on && <span className={styles.sub}>{s.notifiedAt ? 'Participants notified' : 'Not notified'}</span>}
                      </div>
                    </td>
                    <td>
                      <div className={styles.actionsCell}>
                        {d.can.manage && <Button size="sm" icon="calendar" onClick={() => setEdit(r)}>{on ? 'Reschedule' : 'Schedule'}</Button>}
                        <RowMenu label={`Actions for round ${r.no}`}>
                          {(close) => (
                            <>
                              <RowMenuButton icon="edit" onClick={() => (close(), onOpen('results', String(r.no)))}>Update results</RowMenuButton>
                              <RowMenuButton icon="chart" onClick={() => (close(), onOpen('view'))}>Final results</RowMenuButton>
                              {where && (
                                <>
                                  <RowMenuSeparator />
                                  {s.link && <RowMenuButton icon="external" onClick={() => (close(), window.open(s.link, '_blank', 'noopener'))}>Open meeting link</RowMenuButton>}
                                  <RowMenuButton icon="file" onClick={() => (close(), void copy(where))}>{s.link && !s.venue ? 'Copy link' : 'Copy venue'}</RowMenuButton>
                                </>
                              )}
                            </>
                          )}
                        </RowMenu>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {edit && <ScheduleDialog drive={d} rounds={rs} round={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** Today in the browser's time zone, as YYYY-MM-DD. */
const todayIso = () => {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};
const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
/** "HH:MM" from minutes (past midnight runs on as 24:xx, which still sorts after the day's times). */
const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** When a round ends: its end time, or an hour after it starts (the server counts it the same way). */
const endOf = (x: { startTime: string; endTime: string }) => x.endTime || fromMin(toMin(x.startTime) + 60);
/** "14:30" → "2:30 PM". */
const t12 = (t: string) => fmt.clock(fromMin(toMin(t) % (24 * 60)));
const nowHm = () => {
  const t = new Date();
  return `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
};
/** The later / earlier of two YYYY-MM-DD dates. */
const later = (a: string, b?: string) => (b && b > a ? b : a);
const earlier = (a: string, b?: string) => (b && b < a ? b : a);
type Bound = { no: number; name: string; date: string; time: string };
/** A full http(s) link with a host, e.g. https://meet.google.com/abc. */
const validLink = (v: string) => {
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.');
  } catch {
    return false;
  }
};

function ScheduleDialog({ drive, rounds, round, onClose }: { drive: DriveDetail; rounds: RoundRow[]; round: RoundRow; onClose: () => void }) {
  const driveId = drive.id;
  const from = drive.heldFrom;
  const until = drive.heldUntil || drive.heldFrom;
  const driveWindow = from === until ? fmt.date(from) : `${fmt.date(from)} to ${fmt.date(until)}`;
  const qc = useQueryClient();
  const toast = useToast();
  const cat = useQuery({ queryKey: ['placement', 'catalog'], queryFn: () => api.get<Catalog>('/placement/catalog'), staleTime: Infinity });
  const [s, setS] = useState<Schedule>(round.schedule);
  const [notify, setNotify] = useState(true);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const online = isOnline(s.mode);
  const [touched, setTouched] = useState(false);
  // The window this round fits in: after every earlier scheduled round ends (the same day is fine), before any later
  // one starts, inside the drive's dates and not in the past.
  const scheduled = rounds.filter((r) => r.no !== round.no && r.schedule.status === 'SCHEDULED' && r.schedule.date && r.schedule.startTime);
  const after: Bound | undefined = scheduled
    .filter((r) => r.no < round.no)
    .map((r) => ({ no: r.no, name: r.name, date: r.schedule.date, time: endOf(r.schedule) }))
    .sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`))[0];
  const before: Bound | undefined = scheduled
    .filter((r) => r.no > round.no)
    .map((r) => ({ no: r.no, name: r.name, date: r.schedule.date, time: r.schedule.startTime }))
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))[0];
  const today = todayIso();
  const keepsPast = !!round.schedule.date && round.schedule.date < today;
  const minDate = later(later(from, after?.date), keepsPast ? undefined : today);
  const maxDate = earlier(until, before?.date);
  const unscheduledBefore = rounds.filter((r) => r.no < round.no && r.schedule.status !== 'SCHEDULED');
  const windowText = [
    minDate <= maxDate ? (minDate === maxDate ? `On ${fmt.date(minDate)}` : `Between ${fmt.date(minDate)} and ${fmt.date(maxDate)}`) : 'No date fits',
    after && `starts after round ${after.no} ends (${fmt.day(after.date)}, ${t12(after.time)})`,
    before && `ends before round ${before.no} starts (${fmt.day(before.date)}, ${t12(before.time)})`,
  ].filter(Boolean).join(' · ');
  const patch = (p: Partial<Schedule>) => {
    setS((cur) => ({ ...cur, ...p }));
    if ('date' in p || 'startTime' in p || 'endTime' in p) setTouched(true);
    // Editing a field clears its message; switching the mode also clears the venue / link one.
    const cleared = new Set([...Object.keys(p), ...('mode' in p ? ['venue', 'link'] : [])]);
    setErrs((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => !cleared.has(k))));
  };

  /**
   * Same rules as the server, plus "not in the past": the date sits inside the drive; the round starts once the round
   * before has ended (the same day is fine, just later) and ends before the round after starts; times, mode,
   * venue / link and lengths. `live` (while picking a date or time) leaves out "Choose …" for fields not filled yet.
   * The first problem gets focus.
   */
  const check = (live = false) => {
    const e: Record<string, string> = {};
    const moved = s.date !== round.schedule.date || s.startTime !== round.schedule.startTime;
    if (!s.date) {
      if (!live) e.date = 'Choose the date';
    } else if (s.date < from || s.date > until) e.date = from === until ? `The drive is on ${driveWindow} — schedule the round that day` : `The drive runs ${driveWindow} — pick a date in that range`;
    else if (s.date < today && s.date !== round.schedule.date) e.date = 'Pick today or a later date';
    if (!s.startTime) {
      if (!live) e.startTime = 'Choose the start time';
    } else if (s.date === today && moved && s.startTime < nowHm()) e.startTime = 'Pick a time later than now';
    if (s.endTime && s.startTime && s.endTime <= s.startTime) e.endTime = 'Pick a time after the start time';
    // In order with this drive's other scheduled rounds.
    if (!e.date && s.date) {
      if (after && s.date < after.date) e.date = `Round ${after.no} · ${after.name} is on ${fmt.date(after.date)} — pick that day or a later one`;
      else if (before && s.date > before.date) e.date = `Round ${before.no} · ${before.name} is on ${fmt.date(before.date)} — pick that day or an earlier one`;
      else if (!e.startTime && s.startTime) {
        if (after && s.date === after.date && s.startTime < after.time) e.startTime = `Round ${after.no} ends at ${t12(after.time)} that day — start at ${t12(after.time)} or later`;
        else if (before && s.date === before.date && endOf(s) > before.time) {
          if (s.startTime >= before.time) e.startTime = `Round ${before.no} starts at ${t12(before.time)} that day — start earlier so this round ends first`;
          else if (s.endTime) e.endTime ??= `Round ${before.no} starts at ${t12(before.time)} — end this round by then`;
          else e.startTime = `Round ${before.no} starts at ${t12(before.time)} — add an end time by then, or start earlier`;
        }
      }
    }
    if (!s.mode) e.mode = 'Choose the mode';
    else if (online) {
      if (!s.link.trim()) e.link = 'Add the meeting link';
      else if (!validLink(s.link.trim())) e.link = 'Enter a full link, e.g. https://meet.google.com/abc-defg-hij';
    } else if (!s.venue.trim()) e.venue = 'Add the venue';
    else if (s.venue.trim().length < 3) e.venue = 'Write the venue in full, e.g. Main block, Seminar hall 2';
    return e;
  };
  const focusFirstProblem = () =>
    window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>('[role="dialog"] [aria-invalid="true"], [role="dialog"] [data-invalid="true"] button');
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el?.focus({ preventScroll: true });
    }, 0);

  const m = useMutation({
    mutationFn: () => api.put<Rounds>(`/placement/drives/${driveId}/rounds/${round.no}/schedule`, { date: s.date, startTime: s.startTime, endTime: s.endTime, mode: s.mode, venue: s.venue.trim(), link: s.link.trim(), instructions: s.instructions, notify }),
    onSuccess: (r) => {
      invalidateDrive(qc, driveId);
      toast({ message: `${round.name} scheduled${r.notified ? ` · ${r.notified} notified` : ''}` });
      onClose();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError) {
        setErrs(e.fieldErrors);
        focusFirstProblem();
      }
      toast({ message: e.message, tone: 'error' });
    },
  });
  // While picking the date and times, their problems show straight away.
  useEffect(() => {
    if (!touched) return;
    const live = check(true);
    setErrs((cur) => {
      const rest = Object.fromEntries(Object.entries(cur).filter(([k]) => k !== 'date' && k !== 'startTime' && k !== 'endTime'));
      return { ...rest, ...Object.fromEntries(Object.entries(live).filter(([k]) => k === 'date' || k === 'startTime' || k === 'endTime')) };
    });
    // `check` reads the fields below; re-run when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touched, s.date, s.startTime, s.endTime]);
  const submit = () => {
    const e = check();
    setErrs(e);
    if (Object.keys(e).length) return focusFirstProblem();
    m.mutate();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      width={560}
      title={`${round.schedule.status === 'SCHEDULED' ? 'Reschedule' : 'Schedule'} round ${round.no} · ${round.name}`}
      description={`${fmt.int(round.participants)} participant${round.participants === 1 ? '' : 's'} · ${round.duration}`}
      footer={
        <>
          <label className="mr-auto flex cursor-pointer items-center gap-2 text-13 text-ink-2">
            <Checkbox label="Notify participants" checked={notify} onChange={setNotify} />
            Notify participants
          </label>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon="check" loading={m.isPending} onClick={submit}>Save schedule</Button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-3 max-[600px]:grid-cols-1">
        <Field label="Date" required error={errs.date}>{(id, describedBy, invalid) => <Input id={id} type="date" value={s.date} min={minDate <= maxDate ? minDate : from} max={minDate <= maxDate ? maxDate : until} onChange={(e) => patch({ date: e.target.value })} aria-describedby={describedBy} invalid={invalid} />}</Field>
        <Field label="Start time" required error={errs.startTime}>{(id, describedBy, invalid) => <TimeInput id={id} value={s.startTime} min={after && s.date === after.date ? after.time : undefined} max={before && s.date === before.date ? before.time : undefined} onChange={(v) => patch({ startTime: v })} describedBy={describedBy} invalid={invalid} />}</Field>
        <Field label="End time" optional error={errs.endTime}>{(id, describedBy, invalid) => <TimeInput id={id} value={s.endTime} min={s.startTime || undefined} max={before && s.date === before.date ? before.time : undefined} onChange={(v) => patch({ endTime: v })} describedBy={describedBy} invalid={invalid} />}</Field>
      </div>
      {/* When this round can be: inside the drive, after the round before, before the round after. */}
      <p className={cx('-mt-1 flex items-start gap-1.5 text-12', minDate <= maxDate ? 'text-ink-3' : 'text-danger')}>
        <Icon name={minDate <= maxDate ? 'calendar' : 'warn'} size={12} className="mt-[3px] shrink-0" />
        <span>
          {windowText}
          {unscheduledBefore.length > 0 && <span className="text-ink-4"> · round {unscheduledBefore.map((r) => r.no).join(', ')} {unscheduledBefore.length === 1 ? 'isn’t' : 'aren’t'} scheduled yet</span>}
        </span>
      </p>
      <Field label="Mode" required error={errs.mode}>
        {() => (
          <div data-invalid={!!errs.mode || undefined}>
            <Segmented label="Mode" value={s.mode || null} onChange={(v) => patch({ mode: v })} options={(cat.data?.roundModes ?? []).map((x) => ({ value: x, label: x }))} />
          </div>
        )}
      </Field>
      {online ? (
        <Field label="Meeting link" required error={errs.link}>{(id, describedBy, invalid) => <Input id={id} type="url" inputMode="url" maxLength={400} value={s.link} placeholder="https://meet.google.com/…" onChange={(e) => patch({ link: e.target.value })} aria-describedby={describedBy} invalid={invalid} />}</Field>
      ) : (
        <Field label="Venue" required error={errs.venue}>{(id, describedBy, invalid) => <Input id={id} maxLength={200} value={s.venue} placeholder="Main block, Seminar hall 2" onChange={(e) => patch({ venue: e.target.value })} aria-describedby={describedBy} invalid={invalid} />}</Field>
      )}
      <Field label="Instructions" optional help={`${s.instructions.length} / 1000`}>{(id) => <Textarea id={id} maxLength={1000} value={s.instructions} onChange={(e) => patch({ instructions: e.target.value })} placeholder="Carry your college ID and two copies of your resume." className="min-h-[64px]" />}</Field>
    </Dialog>
  );
}
