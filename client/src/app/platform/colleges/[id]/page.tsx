'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { Button, ButtonLink, CreatedStamp, Dialog, ErrorState, Field, Input, KV, Menu, MenuItem, ModuleGlyph, Segmented, SkeletonLines, Status, Tabs, Textarea, useConfirm, useToast } from '@/components/ui';
import { PageBar } from '@/components/shell/PageBar';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { INSTITUTION_LABEL, type CollegeDetail, type CollegeOverview } from '@/lib/platform';
import { renewalTerm } from '../shared';
import { ActivityTab } from './Activity';
import { AdminLogins } from './AdminLogins';
import { EditCollegeModal } from './EditModal';
import { ModulesTab } from './ModulesTab';
import { OverviewTab } from './Overview';
import overviewStyles from './Overview.module.css';

/** A tab's content, straight on the page — the tab already names it. Its action sits on the right, above. */
function Card({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5">
      {action && <div className="flex min-h-8 items-center justify-end gap-1">{action}</div>}
      {children}
    </section>
  );
}

/** Done (green tick) or not yet (dash), for a setup step or a module's check. */
function SetupTick({ ok, small = false }: { ok: boolean; small?: boolean }) {
  return ok ? (
    <span className={cx('mt-px inline-flex shrink-0 items-center justify-center rounded-full bg-[#2F7A4D] text-white', small ? 'h-4 w-4' : 'h-5 w-5')} aria-label="Done">
      <Icon name="check" size={small ? 10 : 12} strokeWidth={3} />
    </span>
  ) : (
    <span className={cx('mt-px inline-flex shrink-0 items-center justify-center font-medium text-ink-4', small ? 'h-4 w-4 text-13' : 'h-5 w-5 text-15')} aria-label="Not done">
      –
    </span>
  );
}

/** Whose move an unfinished setup item is — every setup step is the College Admin's, in the college's own app. */
function WhoTag() {
  return <span className="ml-1.5 inline-flex h-[18px] items-center rounded-full bg-shell px-2 align-[1px] text-115 font-medium text-ink-2">College Admin</span>;
}

/** One setup step: ticked with its one-line facts, or a dash with what is still missing and whose move it is. */
function SetupStepRow({ st }: { st: CollegeDetail['setupSteps'][number] }) {
  return (
    <li className="flex items-start gap-3 border-b border-line-soft py-2.5 last:border-b-0">
      <SetupTick ok={st.done} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={st.done ? 'text-13 font-medium' : 'text-13 font-medium text-ink-2'}>{st.title}</span>
        {st.done ? (
          <span className="text-125 text-ink-3">{st.detail}</span>
        ) : (
          <span className="text-125 text-ink-2">
            {st.left}
            <WhoTag />
          </span>
        )}
      </span>
    </li>
  );
}

const TABS = ['overview', 'college', 'modules', 'pricing', 'subscription', 'admin', 'setup', 'activity'] as const;
type Tab = (typeof TABS)[number];


function CollegeManage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const q = useQuery({ queryKey: ['platform', 'college', id], queryFn: () => api.get<CollegeDetail>(`/platform/colleges/${id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['platform'] });

  const params = useSearchParams();
  // No tab asked for: Overview — or College for a draft, which has nothing to overview yet.
  const [asked, setTab] = useState<Tab | null>(() => (TABS.includes(params.get('tab') as Tab) ? (params.get('tab') as Tab) : null));
  // The Overview tab's numbers load alongside the college, not after it (it only mounts once the college is in).
  useEffect(() => {
    if (!asked || asked === 'overview') void qc.prefetchQuery({ queryKey: ['platform', 'college', id, 'overview'], queryFn: () => api.get<CollegeOverview>(`/platform/colleges/${id}/overview`) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const pickTab = (t: Tab) => {
    setTab(t);
    router.replace(`/platform/colleges/${id}?tab=${t}`, { scroll: false });
  };
  const [edit, setEdit] = useState<null | 'college' | 'modules' | 'pricing' | 'admin'>(null);
  const [editModule, setEditModule] = useState<string | undefined>(undefined);
  const [renewing, setRenewing] = useState(false);
  const [term, setTerm] = useState<'12' | '24' | '36'>('12');
  const [po, setPo] = useState('');
  const [decline, setDecline] = useState<{ itemId: string; name: string } | null>(null);
  const [note, setNote] = useState('');

  const fail = (e: Error) => toast({ message: e.message, tone: 'error' });
  const decide = useMutation({
    mutationFn: (v: { itemId: string; decision: 'approve' | 'decline'; note?: string }) => api.post(`/platform/colleges/${id}/requests/${v.itemId}`, { decision: v.decision, note: v.note }),
    onSuccess: (_r, v) => {
      toast({ message: v.decision === 'approve' ? 'Module enabled — it now appears in their navigation and Home' : 'Request declined — the College Admin was notified' });
      setDecline(null);
      setNote('');
      void refresh();
    },
    onError: fail,
  });
  const renew = useMutation({
    mutationFn: () => api.post<{ startsOn: string; renewsOn: string; next: boolean }>(`/platform/colleges/${id}/renew`, { termMonths: Number(term), poNumber: po.trim() || undefined }),
    onSuccess: (r) => {
      toast({ message: r.next ? `Renewed — next term ${fmt.date(r.startsOn)} – ${fmt.date(r.renewsOn)}` : `Renewed — ${fmt.date(r.startsOn)} – ${fmt.date(r.renewsOn)}` });
      setRenewing(false);
      setPo('');
      void refresh();
    },
    onError: fail,
  });
  const resend = useMutation({
    mutationFn: () => api.post(`/platform/colleges/${id}/resend-invite`),
    onSuccess: () => {
      toast({ message: 'Admin invite resent' });
      void refresh();
    },
    onError: fail,
  });

  const c = q.data;
  if (!c) {
    return (
      <>
        <PageBar platform crumbs={[{ label: 'Colleges', href: '/platform/colleges' }, '…']} />
        <div className="w-full max-w-[1200px] px-8 py-7 max-[900px]:px-4">{q.isError ? <ErrorState message={(q.error as Error).message} onRetry={() => q.refetch()} /> : <SkeletonLines rows={10} />}</div>
      </>
    );
  }

  const short = c.shortName || c.name;
  const draft = c.stage === 'DRAFT';
  const tab: Tab = asked === 'overview' && draft ? 'college' : (asked ?? (draft ? 'college' : 'overview'));
  const discard = async () => {
    if (!(await confirm({ title: `Discard the draft for ${c.name}?`, body: 'The code and workspace address are released.', action: 'Discard draft' }))) return;
    try {
      await api.del(`/platform/drafts/${c.id}`);
      toast({ message: 'Draft discarded' });
      void refresh();
      router.push('/platform/colleges');
    } catch (e) {
      fail(e as Error);
    }
  };

  // Pricing lines, worked out the same way as the server's quote (rounded step by step, like an invoice).
  const p = c.pricing;
  const subtotal = p ? p.platformFee + p.lines.reduce((a, l) => a + l.unitPrice * l.quantity, 0) : 0;
  const discAmt = p ? Math.round(subtotal * (p.discountPct / 100)) : 0;
  const gst = p ? Math.round((subtotal - discAmt) * (p.gstPct / 100)) : 0;
  const sub = c.subscription;
  // A renewal makes the term after the current one — one renewal ahead at a time.
  const next = sub && !sub.next ? renewalTerm(sub.renewsOn, Number(term)) : null;

  return (
    <>
      <PageBar
        platform
        crumbs={[{ label: 'Colleges', href: '/platform/colleges' }, c.name]}
        actions={
          <>
            {draft ? (
              <ButtonLink href={`/platform/onboard/${c.id}`} variant="primary" iconRight="chevRight">
                Continue setup
              </ButtonLink>
            ) : (
              <Button variant="primary" icon="edit" onClick={() => setEdit('college')}>
                Edit
              </Button>
            )}
            <Menu
              align="right"
              trigger={({ toggle }) => (
                <Button aria-label="More actions" onClick={toggle}>
                  <Icon name="dots" size={14} />
                </Button>
              )}
            >
              {(close) => (
                <>
                  {draft && (
                    <MenuItem
                      icon="edit"
                      onClick={() => {
                        setEdit('college');
                        close();
                      }}
                    >
                      Edit details
                    </MenuItem>
                  )}
                  {/* An invite is for an admin with no password yet; one who has a password gets a new temporary one. */}
                  {c.admin?.canResendInvite && (
                    <MenuItem
                      icon="mail"
                      onClick={() => {
                        resend.mutate();
                        close();
                      }}
                    >
                      Resend admin invite
                    </MenuItem>
                  )}
                  {c.admin?.hasPassword && !draft && (
                    <MenuItem
                      icon="lock"
                      onClick={() => {
                        close();
                        router.push(`/platform/colleges/${c.id}?tab=admin`);
                      }}
                    >
                      Reset admin password
                    </MenuItem>
                  )}
                  {draft && (
                    <MenuItem
                      icon="trash"
                      onClick={() => {
                        close();
                        void discard();
                      }}
                    >
                      Discard draft
                    </MenuItem>
                  )}
                </>
              )}
            </Menu>
          </>
        }
      />

      <div className={overviewStyles.collegeHeader}>
        <span className={overviewStyles.collegeMark} aria-hidden="true">{c.code.slice(0, 2)}</span>
        <div className={overviewStyles.collegeIdentity}>
          <div className={overviewStyles.collegeTitle}>
            <h1>{c.name}</h1>
            <Status color={c.stageColor} className={c.stage === 'LIVE' ? 'st-live' : undefined}>{c.stageLabel}</Status>
          </div>
          <div className={overviewStyles.collegeMeta}>
            <span><Icon name="globe" size={13} />{c.workspace}</span>
            <span><Icon name="building" size={13} />{c.code}</span>
            {(c.city || c.state) && <span><Icon name="pin" size={13} />{[c.city, c.state].filter(Boolean).join(', ')}</span>}
          </div>
        </div>
        <div className={overviewStyles.collegeSince}><span>COLLEGE SINCE</span><b>{fmt.date(c.createdAt)}</b></div>
      </div>
      <Tabs<Tab>
        label="College sections"
        value={tab}
        onChange={pickTab}
        className={overviewStyles.collegeTabs}
        items={[
          ...(draft ? [] : [{ value: 'overview' as const, label: 'Overview' }]),
          { value: 'college', label: 'College' },
          { value: 'modules', label: 'Modules' },
          { value: 'pricing', label: 'Pricing' },
          { value: 'subscription', label: 'Subscription' },
          { value: 'admin', label: 'Admin login' },
          { value: 'setup', label: 'Setup' },
          { value: 'activity', label: 'Activity' },
        ]}
      />
      {/* Overview, Modules, Setup and Activity use the full width; the form-like tabs keep a readable width. */}
      <div className={tab === 'overview' ? overviewStyles.overviewCanvas : cx('flex w-full flex-col gap-5 px-8 py-6 max-[900px]:px-4', !['activity', 'modules', 'setup'].includes(tab) && 'max-w-[960px]')}>
        {tab === 'overview' && <OverviewTab college={c} onNavigate={(destination) => {
          pickTab(destination);
          document.getElementById('main')?.scrollIntoView({ block: 'start' });
        }} />}
        {tab === 'activity' && <ActivityTab id={c.id} />}
        {tab === 'college' && (
          <>
            <Card title="College">
              <KV k="College name" kw={140}>
                {c.name}
              </KV>
              <KV k="Short name" kw={140}>
                {c.shortName || '—'}
              </KV>
              <KV k="College code" kw={140}>
                <span className="mono">{c.code}</span>
              </KV>
              <KV k="Workspace address" kw={140}>
                <span className="mono">{c.workspace}</span>
              </KV>
              <KV k="Status" kw={140}>
                {c.institution ? INSTITUTION_LABEL[c.institution] : '—'}
              </KV>
              {c.institution !== 'UNIVERSITY' && (
                <KV k="University" kw={140}>
                  {c.affiliation || '—'}
                </KV>
              )}
              <KV k="Type" kw={140}>
                {c.type}
              </KV>
              <KV k="Location" kw={140}>
                {[c.city, c.state].filter(Boolean).join(', ') || '—'}
              </KV>
              <KV k="Licensed users" kw={140}>
                <span className="num">{fmt.int(c.students)}</span>
              </KV>
              <KV k="Email domain" kw={140}>
                {c.emailDomain ? `@${c.emailDomain}` : '—'}
              </KV>
              <KV k="Account owner" kw={140}>
                {c.accountOwner || '—'}
              </KV>
            </Card>

          </>
        )}
        {tab === 'modules' && (
          <ModulesTab
            c={c}
            onEdit={(moduleKey) => {
              setEditModule(moduleKey);
              setEdit('modules');
            }}
            onApprove={(itemId) => decide.mutate({ itemId, decision: 'approve' })}
            approving={decide.isPending && decide.variables?.decision === 'approve'}
            onDecline={setDecline}
          />
        )}
        {tab === 'pricing' && (
          <>
            <Card title="Pricing">
              {!p ? (
                <span className="text-13 text-ink-3">Not priced</span>
              ) : (
                <div className="flex flex-col text-13">
                  <div className="flex h-9 items-center gap-3 border-b border-line-soft">
                    <span className="flex-1">Platform fee</span>
                    <span className="text-ink-3">flat / year</span>
                    <span className="num w-[110px] text-right">{fmt.inr(p.platformFee)}</span>
                  </div>
                  {p.lines.map((l) => (
                    <div key={l.key} className="flex h-9 items-center gap-3 border-b border-line-soft">
                      <span className="flex-1">{l.name}</span>
                      <span className="num text-ink-3">{l.model === 'FLAT' ? 'flat / year' : `₹${l.unitPrice} × ${fmt.int(l.quantity)} ${l.unitLabel}s`}</span>
                      <span className="num w-[110px] text-right">{fmt.inr(l.unitPrice * l.quantity)}</span>
                    </div>
                  ))}
                  <div className="flex h-9 items-center gap-3 border-b border-line-soft">
                    <span className="flex-1">Discount</span>
                    <span className="num text-ink-3">{p.discountPct}%</span>
                    <span className="num w-[110px] text-right">{discAmt ? `− ${fmt.inr(discAmt)}` : '—'}</span>
                  </div>
                  <div className="flex h-9 items-center gap-3 border-b border-line-soft text-ink-3">
                    <span className="flex-1">GST</span>
                    <span className="num">{p.gstPct}%</span>
                    <span className="num w-[110px] text-right">{fmt.inr(gst)}</span>
                  </div>
                  <div className="flex h-11 items-center gap-3 text-14 font-semibold">
                    <span className="flex-1">Annual value</span>
                    <span className="num">{c.acvFull ? fmt.inr(c.acvFull) : '—'}</span>
                  </div>
                </div>
              )}
            </Card>

          </>
        )}
        {tab === 'subscription' && (
          <>
            <Card
              title="Subscription"
              action={
                !draft &&
                sub &&
                !sub.next && (
                  <Button size="sm" icon="rotate" onClick={() => setRenewing(true)}>
                    Renew
                  </Button>
                )
              }
            >
              {!sub ? (
                <span className="text-13 text-ink-3">No subscription yet</span>
              ) : (
                <>
                  {/* The term containing today stays as it is until it ends; a renewal agreed ahead is the next term. */}
                  <KV k="Current term" kw={150}>
                    <span className="num">
                      {fmt.date(sub.startsOn)} – {fmt.date(sub.renewsOn)}
                    </span>
                  </KV>
                  <KV k="PO number" kw={150}>
                    {sub.poNumber || '—'}
                  </KV>
                  {sub.next && (
                    <>
                      <KV k="Next term (renewed)" kw={150}>
                        <span className="num">
                          {fmt.date(sub.next.startsOn)} – {fmt.date(sub.next.renewsOn)}
                        </span>
                      </KV>
                      <KV k="Next term PO" kw={150}>
                        {sub.next.poNumber || '—'}
                      </KV>
                    </>
                  )}
                  <KV k="Renewal" kw={150}>
                    <span className={c.renewSoon ? 'num font-medium' : 'num'}>
                      {fmt.date(sub.renewal)}
                      {sub.renewIn != null && <span className="text-ink-3"> · {sub.renewIn < 0 ? `ended ${fmt.int(-sub.renewIn)} days ago` : sub.renewIn === 0 ? 'today' : `in ${fmt.int(sub.renewIn)} days`}</span>}
                    </span>
                  </KV>
                  <KV k="Licensed users" kw={150}>
                    <span className="num">{fmt.int(c.students)}</span>
                  </KV>
                  <KV k="Previous annual value" kw={150}>
                    <span className="num">{sub.previousAcv ? fmt.inr(sub.previousAcv) : '—'}</span>
                  </KV>
                </>
              )}
            </Card>
          </>
        )}
        {tab === 'admin' && <AdminLogins c={c} />}
        {tab === 'setup' && (
          <Card title="Setup">
            {/* The three phases the College Admin's own Setup page shows; then each module's own checklist (steps 6 and 7). */}
            <div className="grid grid-cols-3 gap-3 max-[1000px]:grid-cols-1">
              {c.setupPhases.map((p) => (
                <section key={p.key} aria-label={p.title} className="rounded-12 border border-card bg-white px-4 pt-3 pb-1">
                  <h3 className="text-13 font-semibold">{p.title}</h3>
                  <ol className="flex flex-col">
                    {p.steps.map((n) => {
                      const st = c.setupSteps.find((x) => x.n === n);
                      return st ? <SetupStepRow key={n} st={st} /> : null;
                    })}
                  </ol>
                </section>
              ))}
            </div>
            {c.setupModules.length > 0 && (
              <section aria-label="Modules" className="rounded-12 border border-card bg-white px-4 pt-3 pb-1">
                <h3 className="text-13 font-semibold">Modules</h3>
                {c.setupModules.map((m) => (
                  <div key={m.key} className="grid grid-cols-[180px_minmax(0,1fr)] items-start gap-4 border-b border-line-soft py-3 last:border-b-0 max-[700px]:grid-cols-1 max-[700px]:gap-2">
                    <span className="flex min-w-0 items-center gap-2 text-13 font-medium">
                      <ModuleGlyph color={m.color} icon={m.icon} />
                      <span className="truncate">{m.name}</span>
                    </span>
                    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 max-[900px]:grid-cols-1">
                      {m.checks.map((ch) => (
                        <li key={ch.label} className="flex min-w-0 items-start gap-2 text-13">
                          <SetupTick ok={ch.ok} small />
                          <span className="min-w-0">
                            <span className={ch.ok ? undefined : 'text-ink-2'}>{ch.label}</span>
                            {ch.note && <span className="text-ink-3"> · {ch.note}</span>}
                            {!ch.ok && <WhoTag />}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            )}
          </Card>
        )}
      </div>

      {edit && (
        <EditCollegeModal
          c={c}
          start={edit}
          focusModule={editModule}
          onClose={() => {
            setEdit(null);
            setEditModule(undefined);
          }}
        />
      )}


      {renewing && next && (
        <Dialog
          open
          onClose={() => setRenewing(false)}
          title={`Renew ${short}`}
          width={480}
          footer={
            <>
              <Button onClick={() => setRenewing(false)}>Cancel</Button>
              <Button variant="primary" loading={renew.isPending} onClick={() => renew.mutate()}>
                Renew to {fmt.date(next.renewsOn)}
              </Button>
            </>
          }
        >
          <div className="flex flex-col gap-4">
            <Field label="Term">
              {() => (
                <Segmented<'12' | '24' | '36'>
                  label="Term"
                  value={term}
                  onChange={setTerm}
                  options={[
                    { value: '12', label: '1 year' },
                    { value: '24', label: '2 years' },
                    { value: '36', label: '3 years' },
                  ]}
                />
              )}
            </Field>
            <div className="flex flex-col gap-1.5 rounded-10 border border-card bg-subtle p-3 text-13">
              <KV k="Current term ends" kw={130}>
                {fmt.date(sub?.renewsOn)}
              </KV>
              <KV k="New term" kw={130}>
                <span className="num">
                  {fmt.date(next.startsOn)} – {fmt.date(next.renewsOn)}
                </span>
              </KV>
              <KV k="Annual value" kw={130}>
                <span className="num">{c.acvFull ? fmt.inr(c.acvFull) : 'Not priced'}</span>
              </KV>
              <KV k="Modules" kw={130}>
                {c.moduleItems.map((m) => m.name).join(', ') || '—'}
              </KV>
            </div>
            <Field label="PO number for the new term" optional>
              {(fid) => <Input id={fid} value={po} onChange={(e) => setPo(e.target.value)} placeholder="None" maxLength={60} />}
            </Field>
          </div>
        </Dialog>
      )}

      <Dialog
        open={!!decline}
        onClose={() => setDecline(null)}
        title={`Decline ${decline?.name ?? ''}?`}
        description="The College Admin is notified with your note. Nothing is charged."
        footer={
          <>
            <Button onClick={() => setDecline(null)}>Cancel</Button>
            <Button variant="primary" disabled={note.trim().length < 5} loading={decide.isPending} onClick={() => decline && decide.mutate({ itemId: decline.itemId, decision: 'decline', note: note.trim() })}>
              Decline request
            </Button>
          </>
        }
      >
        <Field label="Note to the college" required help="At least 5 characters">
          {(fid) => <Textarea id={fid} data-autofocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Let’s align this with your renewal in September" />}
        </Field>
      </Dialog>
    </>
  );
}

export default function Page() {
  return (
    <Suspense>
      <CollegeManage />
    </Suspense>
  );
}
