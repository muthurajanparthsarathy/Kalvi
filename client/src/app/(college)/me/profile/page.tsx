'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Avatar, Button, ButtonLink, Dialog, ModuleGlyph, SkeletonLines, Status } from '@/components/ui';
import { NotWillingDialog, StudentTabBar, useMyPlacement, usePreference, WindowNotice } from '@/components/placement/student';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useMe } from '@/lib/session';

type Details = {
  name: string;
  initial: string;
  email: string;
  alternateEmail: string;
  phone: string;
  gender: string;
  kind: 'STUDENT' | 'FACULTY' | 'STAFF' | null;
  registerNo: string;
  designation: string;
  degree: string;
  degreeShort: string;
  department: string;
  departmentCode: string;
  section: string;
  batch: string;
  admissionYear: string;
};

function Detail({ k, children, mono }: { k: string; children: ReactNode; mono?: boolean }) {
  const empty = children == null || children === '';
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-shell py-2.5 text-135 last:border-b-0">
      <span className="shrink-0 text-ink-3">{k}</span>
      <span className={`min-w-0 break-words text-right ${empty ? 'text-ink-5' : ''} ${mono && !empty ? 'mono' : ''}`}>{empty ? 'Not added' : children}</span>
    </div>
  );
}

/** Student profile — placement preference, your details, your modules, placement history. */
export default function Profile() {
  const { data: me } = useMe();
  const details = useQuery({ queryKey: ['me', 'details'], queryFn: () => api.get<Details>('/me/details'), enabled: !!me && me.kind === 'college' });
  const placementVisible = !!me?.modules.some((m) => m.key === 'placement') || !!me?.optedOut.includes('placement');
  const q = useMyPlacement(!!me && me.user.kind === 'STUDENT' && placementVisible);
  const pref = usePreference();
  const [sheet, setSheet] = useState(false);
  const [notSheet, setNotSheet] = useState(false);
  if (!me) return <SkeletonLines rows={6} className="p-8" />;
  const d = q.data;
  const dt = details.data;
  const p = d?.participation;
  const optedOut = p?.status === 'NOT_INTERESTED';

  return (
    <div className="flex min-h-full flex-col bg-shell">
      <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col gap-3.5 px-4 pb-6 pt-8">
        <div className="flex items-center gap-3">
          <Avatar initials={me.user.initials} size={48} tone="accent" />
          <span className="flex flex-col leading-[1.3]">
            <b className="text-18 font-semibold">{me.user.name}</b>
            <span className="text-13 text-ink-3">
              {(dt?.registerNo || d?.student.roll) && <span className="mono">{dt?.registerNo || d?.student.roll}</span>}
              {dt ? ` · ${[dt.degreeShort, dt.departmentCode, dt.section && `Section ${dt.section}`].filter(Boolean).join(' · ')}` : d?.student.programme ? ` · ${d.student.programme}` : ''}
            </span>
          </span>
        </div>

        {d && <WindowNotice d={d} />}

        {p && d?.season && (
          <section className={`flex animate-fade flex-col gap-3 rounded-14 bg-white px-4 py-3.5 ${optedOut ? '' : 'shadow-[0_0_0_1.5px_#B5602A]'}`}>
            <div className="flex items-center gap-2">
              <ModuleGlyph color="#B5602A" icon="M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
              <b className="text-14 font-semibold">Placement</b>
              <span className="ml-auto">{optedOut ? <Status tone="neutral">Not taking part</Status> : <Status color="#B5602A">{p.label}</Status>}</span>
            </div>
            {optedOut ? (
              <>
                <span className="text-135 text-ink-3">
                  Reason: {p.reason} · recorded {fmt.day(p.respondedAt)} via {p.source?.toLowerCase()}. Drives are view-only — you can’t register or apply.
                </span>
                {p.pendingRequest ? (
                  <span className="text-13 text-ink-2">Your request to take part is with the Placement Officer.</span>
                ) : (
                  <Button size="lg" onClick={() => setSheet(true)}>
                    Change preference
                  </Button>
                )}
              </>
            ) : p.status === 'NOT_DECIDED' ? (
              <span className="text-135 text-ink-3">You haven’t decided yet — answer from your home screen.</span>
            ) : (
              <>
                <span className="text-135">{p.status === 'INTERESTED' ? 'Register to get drive alerts — your details are already filled in.' : 'You’re in the placement process.'}</span>
                <div className="flex flex-wrap gap-2">
                  {p.status === 'INTERESTED' && (
                    <ButtonLink href="/me/placement/register" variant="primary" size="lg">
                      Continue registration
                    </ButtonLink>
                  )}
                  {!p.pendingRequest && (
                    <Button size="lg" variant="ghost" onClick={() => setNotSheet(true)}>
                      I’m not willing to participate
                    </Button>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        <section className="rounded-14 bg-white px-4 py-1.5">
          <div className="flex items-baseline justify-between py-3">
            <span className="text-12 font-medium text-ink-3">Your details</span>
            <span className="text-11 text-ink-4">From your college records</span>
          </div>
          {!dt ? (
            <SkeletonLines rows={5} className="pb-3" />
          ) : (
            <>
              <Detail k="Name">{`${dt.name}${dt.initial ? ` ${dt.initial}` : ''}`}</Detail>
              <Detail k={dt.kind === 'STUDENT' ? 'Register number' : 'Employee ID'} mono>
                {dt.registerNo}
              </Detail>
              <Detail k="Email">{dt.email}</Detail>
              <Detail k="Alternate email">{dt.alternateEmail}</Detail>
              <Detail k="Phone" mono>
                {dt.phone}
              </Detail>
              <Detail k="Gender">{dt.gender}</Detail>
              {dt.kind === 'STUDENT' ? (
                <>
                  <Detail k="Degree">{dt.degree}</Detail>
                  <Detail k="Department">{dt.department}</Detail>
                  <Detail k="Section">{dt.section}</Detail>
                  <Detail k="Batch" mono>
                    {dt.batch}
                  </Detail>
                  <Detail k="Admission year" mono>
                    {dt.admissionYear}
                  </Detail>
                </>
              ) : (
                <>
                  <Detail k="Designation">{dt.designation}</Detail>
                  <Detail k="Department">{dt.department}</Detail>
                </>
              )}
              <p className="py-2.5 text-12 text-ink-3">Something wrong? Ask your HOD to correct it in People — it updates everywhere.</p>
            </>
          )}
        </section>

        <section className="rounded-14 bg-white px-4 py-1.5">
          <div className="flex items-baseline justify-between py-3">
            <span className="text-12 font-medium text-ink-3">Your modules</span>
            <span className="text-11 text-ink-4">Turned on for you by your college</span>
          </div>
          {me.modules.length === 0 && <p className="pb-3 text-13 text-ink-3">No modules are turned on for you yet.</p>}
          {me.modules.map((m) => {
            const placement = m.key === 'placement';
            const status = placement ? (optedOut ? 'Drives only' : p?.status === 'NOT_DECIDED' ? 'Not decided' : p?.label ?? 'Active') : 'Active';
            return (
              <Link key={m.key} href={placement ? (optedOut ? '/placement/drives' : '/me/placement') : m.href} className="flex items-center gap-3 border-b border-shell py-3 text-14 last:border-b-0 hover:bg-hover">
                <ModuleGlyph color={m.color} icon={m.icon} />
                <span className="flex-grow">{m.name}</span>
                {placement ? <Status color={optedOut ? '#9A9893' : '#B5602A'}>{status}</Status> : <span className="flex items-center gap-1 text-12 text-ok"><Icon name="check" size={13} />Active</span>}
                <Icon name="chevRight" size={14} className="text-ink-4" />
              </Link>
            );
          })}
        </section>

        {p && (
          <section className="rounded-14 bg-white px-4 py-3">
            <span className="lbl">Placement history</span>
            <div className="pt-1.5">
              {p.history.map((h, i) => (
                <div key={h.id} className="relative flex gap-2.5 pb-3 last:pb-0">
                  {i < p.history.length - 1 && <span aria-hidden className="absolute bottom-0 left-[4px] top-3 w-px bg-card" />}
                  <i className="z-[1] mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: i === 0 ? '#B5602A' : '#C4C2BD' }} />
                  <span className="flex flex-col leading-[1.35]">
                    <b className="font-medium">{h.label}</b>
                    <span className="text-12 text-ink-3">{h.meta}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
      <StudentTabBar />

      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        title="Take part in placements?"
        footer={
          <>
            <Button onClick={() => setSheet(false)}>Keep my answer</Button>
            <Button variant="primary" loading={pref.isPending} onClick={() => pref.mutate({ to: 'INTERESTED' }, { onSuccess: () => setSheet(false) })}>
              Yes, I want to take part
            </Button>
          </>
        }
      >
        <div className="flex items-center gap-2.5 text-14">
          <Status tone="neutral">Not interested</Status>
          <Icon name="nav" size={16} className="text-ink-4" />
          <Status color="#B5602A">Interested</Status>
        </div>
        <p className="text-14 text-ink-3">{d?.season?.open ? 'Placement comes back in your app and you’ll register next.' : 'The window has closed, so this goes to the Placement Officer as a request.'} Your earlier answer stays in your history.</p>
      </Dialog>
      <NotWillingDialog open={notSheet} onClose={() => setNotSheet(false)} closesAt={d?.season?.closesAt} />
    </div>
  );
}
