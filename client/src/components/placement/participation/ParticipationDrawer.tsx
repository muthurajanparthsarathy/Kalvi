'use client';

/**
 * One student's placement participation, opened from a table row: decision, registration and its window, other
 * modules (opting out removes nothing) and the preference history; the actions the viewer may take sit in the footer.
 */
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink, Drawer, ErrorState, PersonPhoto, SkeletonLines, Status, useToast } from '@/components/ui';
import { CompletionMeter } from '@/components/placement/hub/RegWindow';
import { CodingLines } from '@/components/placement/coding/CodingLines';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { WINDOW_TONE } from '@/lib/placementHub';
import { REG_LABEL, REG_TONE, type Detail } from './model';
import styles from './participation.module.css';

const HISTORY_DOT: Record<string, string> = { a: 'var(--color-m-placement)', n: 'var(--color-ink-3)', s: 'var(--color-accent)' };

export function ParticipationDrawer({ userId, image, canReview, onClose, onChange, onWindow }: { userId: string | null; image?: string | null; canReview: boolean; onClose: () => void; onChange: (d: Detail) => void; onWindow: (userId: string) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['placement', 'detail', userId], queryFn: () => api.get<Detail>(`/placement/participation/${userId}`), enabled: !!userId });
  const act = useMutation({
    mutationFn: (action: 'remind') => api.post('/placement/participation/bulk', { action, ids: [userId] }),
    onSuccess: () => {
      toast({ message: 'Reminder sent' });
      void qc.invalidateQueries({ queryKey: ['placement'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: 'approve' | 'decline' }) => api.post(`/placement/requests/${v.id}`, { decision: v.decision }),
    onSuccess: (_r, v) => {
      toast({ message: v.decision === 'approve' ? 'Request approved — preference updated' : 'Request declined' });
      void qc.invalidateQueries({ queryKey: ['placement'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const closeNow = useMutation({
    mutationFn: () => api.post<{ updated: number; skipped: string[] }>('/placement/participation/window', { action: 'close', ids: [userId] }),
    onSuccess: () => {
      toast({ message: 'Registration closed for this student' });
      void qc.invalidateQueries({ queryKey: ['placement'] });
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const resume = useMutation({
    mutationFn: () => api.get<{ url: string }>(`/placement/participation/${userId}/resume`),
    onSuccess: (r) => window.open(r.url, '_blank', 'noopener'),
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const d = q.data?.userId === userId ? q.data : undefined;
  const windowSet = d && (d.window.state === 'OPEN' || d.window.state === 'SCHEDULED');
  // DPC verification and PC confirmation happen in the registration review — the drawer links there.
  const reviewStep = d && canReview && (d.status === 'REGISTERED' || d.status === 'VERIFIED') ? (d.status === 'REGISTERED' ? 'DPC verification' : 'PC confirmation') : null;
  const footer = d && (d.can.change || d.can.remind || reviewStep) && (
    <>
      {d.can.change && <Button onClick={() => onChange(d)}>Change on behalf</Button>}
      {d.can.remind && <Button icon="mail" loading={act.isPending} onClick={() => act.mutate('remind')}>Send reminder</Button>}
      <span className="flex-1" />
      {reviewStep && <ButtonLink variant="primary" icon="file" href={`/placement/registrations/${d.userId}`}>Review · {reviewStep}</ButtonLink>}
    </>
  );

  return (
    <Drawer
      open={!!userId}
      onClose={onClose}
      width={440}
      title={d?.name ?? 'Student'}
      subtitle={d ? [d.roll, d.programme, d.batch].filter(Boolean).join(' · ') : 'Loading…'}
      headerExtra={
        d && (
          <Link href={`/placement/registrations/${d.userId}`} className={styles.drawerLink} title="Open the placement profile">
            Profile<Icon name="external" size={12} />
          </Link>
        )
      }
      footer={footer || undefined}
    >
      <div className={styles.drawerBody}>
        {!d ? (
          q.isError ? <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} /> : <SkeletonLines rows={10} />
        ) : (
          <>
            <div className={styles.drawerHead}>
              <PersonPhoto name={d.name} src={image} size={44} />
              <div className={styles.drawerHeadText}>
                <Status color={d.color}>{d.label}</Status>
                <span>{d.respondedAt ? `Responded ${fmt.day(d.respondedAt)}${d.source !== '—' ? ` via ${d.source.toLowerCase()}` : ''}` : 'Hasn’t responded yet'}</span>
              </div>
            </div>

            {d.pendingRequest && (
              <div className={styles.request}>
                <b>Asked to change to {d.pendingRequest.label.toLowerCase()}</b>
                <span>
                  {fmt.day(d.pendingRequest.at)} · after the window closed{d.pendingRequest.reason ? ` · ${d.pendingRequest.reason}` : ''}
                  {d.pendingRequest.note ? ` — “${d.pendingRequest.note}”` : ''}
                </span>
                {d.can.decideRequest && (
                  <div className={styles.requestActions}>
                    <Button size="sm" loading={decide.isPending && decide.variables?.decision === 'decline'} onClick={() => decide.mutate({ id: d.pendingRequest!.id, decision: 'decline' })}>Decline</Button>
                    <Button size="sm" variant="primary" loading={decide.isPending && decide.variables?.decision === 'approve'} onClick={() => decide.mutate({ id: d.pendingRequest!.id, decision: 'approve' })}>Approve request</Button>
                  </div>
                )}
              </div>
            )}

            <section className={styles.drawerSection}>
              <h3>Placement decision</h3>
              <dl className={styles.facts}>
                <div><dt>Responded on</dt><dd>{d.respondedAt ? fmt.day(d.respondedAt) : <span className={styles.none}>Not yet</span>}</dd></div>
                <div><dt>Responded via</dt><dd>{d.source !== '—' ? d.source : <span className={styles.none}>—</span>}</dd></div>
                {d.status === 'NOT_INTERESTED' && <div className={styles.factWide}><dt>Reason</dt><dd>{d.reason}</dd></div>}
              </dl>
            </section>

            {d.status !== 'NOT_INTERESTED' && (
              <section className={styles.drawerSection}>
                <h3 className={styles.headWithStatus}>Registration <Status tone={REG_TONE[d.registrationState]}>{REG_LABEL[d.registrationState]}</Status></h3>
                <CompletionMeter c={d.registrationState === 'NOT_STARTED' ? { ...d.completion, percent: 0, done: 0, items: d.completion.items.map((i) => ({ ...i, done: false })) } : d.completion} />
                {d.registration && (
                  <dl className={styles.facts}>
                    <div><dt>CGPA</dt><dd>{d.registration.cgpa ?? <span className={styles.none}>—</span>}</dd></div>
                    <div><dt>Active backlogs</dt><dd>{d.registration.backlogs}</dd></div>
                    <div className={styles.factWide}>
                      <dt>Resume</dt>
                      <dd>
                        {d.registration.hasResume ? (
                          <button type="button" className={styles.linkButton} onClick={() => resume.mutate()}>{d.registration.resumeName ?? 'Resume'}<Icon name="external" size={11} /></button>
                        ) : (
                          <span className={styles.none}>No resume on file</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                )}
                <div className={styles.windowBox}>
                  <div className={styles.windowText}>
                    <span className={styles.windowLabel}>Registration window</span>
                    <Status tone={WINDOW_TONE[d.window.state]}>{d.window.label}</Status>
                    {d.window.opensAt && <span className={styles.sub}>{fmt.dayTime(d.window.opensAt)} → {fmt.dayTime(d.window.closesAt)}</span>}
                    {d.window.setBy && <span className={styles.sub}>Set by {d.window.setBy}{d.window.setAt ? ` · ${fmt.dayTime(d.window.setAt)}` : ''}</span>}
                  </div>
                  {d.can.window && (
                    <div className={styles.windowActions}>
                      <Button size="sm" icon="calendar" onClick={() => onWindow(d.userId)}>{windowSet ? 'Change dates' : 'Open registration'}</Button>
                      {windowSet && <Button size="sm" icon="lock" loading={closeNow.isPending} onClick={() => closeNow.mutate()}>Close now</Button>}
                    </div>
                  )}
                </div>
              </section>
            )}

            {d.status !== 'NOT_INTERESTED' && (
              <section className={styles.drawerSection}>
                <h3>Coding <small>from the student’s public profiles</small></h3>
                <CodingLines s={d.coding} userId={d.userId} />
              </section>
            )}

            {d.otherModules.length > 0 && (
              <section className={styles.drawerSection}>
                <h3>Other modules <small>unaffected by this decision</small></h3>
                <div className={styles.modules}>
                  {d.otherModules.map((m) => (
                    <Status key={m.key} tone={m.active ? 'ok' : 'neutral'}>{m.name}{m.active ? '' : ' · off'}</Status>
                  ))}
                </div>
              </section>
            )}

            <section className={styles.drawerSection}>
              <h3>Preference history</h3>
              {d.history.length ? (
                <ol className={styles.history}>
                  {d.history.map((h) => (
                    <li key={h.id}>
                      <i style={{ background: HISTORY_DOT[h.kind] ?? 'var(--color-ink-5)' }} />
                      <div>
                        <b>{h.title}</b>
                        <span>{h.meta}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className={cx(styles.muted)}>Nothing recorded yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </Drawer>
  );
}
