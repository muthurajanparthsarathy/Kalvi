'use client';

/**
 * Product scenes for the landing pages, drawn in HTML and SVG (no screenshots): placement analytics, the hall
 * schedule, a drive's pipeline, a hall's readiness list and the three-step onboarding. Each animates in — bars grow,
 * rings fill, lines draw, items tick — once its frame has `.on` (see Animate in motion.tsx).
 */
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { cx } from '@/lib/format';

const NAMES = ['Aishwarya', 'Bharath', 'Divya', 'Gowtham', 'Janani', 'Karthik', 'Nithya', 'Pradeep', 'Ramya', 'Santhosh'];
const TONES = ['#b5602a', '#4a58b8', '#2c7a8a', '#a0436f', '#7a5bb0', '#5d7a2e', '#1d5d52'];
const initial = (n: string) => n[0]!;

export function Avatar({ i, size = 22, className }: { i: number; size?: number; className?: string }) {
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white', className)} style={{ width: size, height: size, fontSize: size * 0.42, background: TONES[i % TONES.length] }} aria-hidden="true">
      {initial(NAMES[i % NAMES.length]!)}
    </span>
  );
}

/** A browser-window frame around a scene. */
export function Window({ title, children, dark, className, url = 'rvs.kalvi.app', style }: { title: string; children: ReactNode; dark?: boolean; className?: string; url?: string; style?: CSSProperties }) {
  return (
    <div className={cx('overflow-hidden rounded-14 border shadow-[0_30px_80px_-40px_rgba(23,24,27,.5)]', dark ? 'border-white/12 bg-[#101115] text-white' : 'border-ink/10 bg-white text-ink', className)} style={style}>
      <div className={cx('flex h-9 items-center gap-2 border-b px-3', dark ? 'border-white/8 bg-[#15161b]' : 'border-ink/6 bg-[#f6f5f3]')}>
        <span className="flex gap-1.5" aria-hidden="true">
          <i className="h-2.5 w-2.5 rounded-full bg-[#ff5f57]" />
          <i className="h-2.5 w-2.5 rounded-full bg-[#febc2e]" />
          <i className="h-2.5 w-2.5 rounded-full bg-[#28c840]" />
        </span>
        <span className={cx('mx-auto flex h-6 items-center gap-1.5 rounded-6 px-3 text-11', dark ? 'bg-white/6 text-white/50' : 'bg-white text-ink-4 shadow-[inset_0_0_0_1px_rgba(23,24,27,.06)]')}>
          <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <rect x="2.5" y="5" width="7" height="5" rx="1" />
            <path d="M4 5V3.5a2 2 0 0 1 4 0V5" />
          </svg>
          {url}
          <span className="opacity-60">/ {title}</span>
        </span>
      </div>
      {children}
    </div>
  );
}

const Tile = ({ label, value, sub, dark, delay, tone }: { label: string; value: string; sub?: string; dark?: boolean; delay: number; tone: string }) => (
  <div className={cx('l-pop flex items-center gap-2.5 rounded-10 border px-3 py-2.5', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')} style={{ transitionDelay: `${delay}ms` }}>
    <span className="h-7 w-7 shrink-0 rounded-7" style={{ background: tone }} aria-hidden="true" />
    <span className="flex min-w-0 flex-col leading-tight">
      <span className={cx('text-[10.5px]', dark ? 'text-white/50' : 'text-ink-4')}>{label}</span>
      <b className="text-[15px] font-semibold">{value}</b>
      {sub && <span className={cx('text-[10px]', dark ? 'text-white/40' : 'text-ink-4')}>{sub}</span>}
    </span>
  </div>
);

/** Placement → Analytics: tiles, a placement-rate ring, a status donut, department bars and a season line. */
export function MockAnalytics({ dark, compact }: { dark?: boolean; compact?: boolean }) {
  const ring = 2 * Math.PI * 34;
  const parts = [
    ['Placed', 0.46, '#1baf7a'],
    ['In drives', 0.08, '#2a78d6'],
    ['Not placed', 0.3, '#e34948'],
    ['Not yet', 0.16, '#eda100'],
  ] as const;
  const bars = [
    ['CSE', 0.62],
    ['ECE', 0.55],
    ['EEE', 0.5],
    ['MECH', 0.46],
    ['CIVIL', 0.38],
  ] as const;
  const line = 'M0 86 C 40 80, 60 72, 90 64 S 150 48, 190 40 S 260 24, 300 14';
  let acc = 0;
  return (
    <div className={cx('flex flex-col gap-3 p-3', dark ? 'bg-[#101115]' : 'bg-[#f7f6f3]')}>
      <div className="grid grid-cols-4 gap-2 max-[600px]:grid-cols-2">
        <Tile label="Students" value="1,000" sub="4 batches" dark={dark} delay={0} tone="#1d5d52" />
        <Tile label="Placed" value="464" sub="46% of interested" dark={dark} delay={80} tone="#2f7a4d" />
        <Tile label="Drives" value="37" sub="12 companies" dark={dark} delay={160} tone="#4a58b8" />
        <Tile label="Highest" value="₹14.6 L" sub="avg ₹5.0 L" dark={dark} delay={240} tone="#b5602a" />
      </div>
      <div className={cx('grid gap-2', compact ? 'grid-cols-2' : 'grid-cols-3 max-[600px]:grid-cols-1')}>
        <div className={cx('flex items-center gap-3 rounded-10 border p-3', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')}>
          <svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true">
            <circle cx="42" cy="42" r="34" fill="none" stroke={dark ? 'rgba(255,255,255,.1)' : '#eceae5'} strokeWidth="9" />
            {parts.map(([label, v, c]) => {
              const off = acc;
              acc += v;
              return <circle key={label} className="l-ring" cx="42" cy="42" r="34" fill="none" stroke={c} strokeWidth="9" strokeDasharray={`${v * ring - 2} ${ring}`} strokeDashoffset={ring * (0.25 - off)} style={{ transitionDelay: `${300 + off * 900}ms` }} />;
            })}
          </svg>
          <ul className="flex flex-col gap-1 text-[10.5px]">
            {parts.map(([label, v, c]) => (
              <li key={label} className="flex items-center gap-1.5">
                <i className="h-2 w-2 rounded-full" style={{ background: c }} />
                <span className={dark ? 'text-white/70' : 'text-ink-2'}>{label}</span>
                <b className="ml-auto pl-3 font-semibold">{Math.round(v * 100)}%</b>
              </li>
            ))}
          </ul>
        </div>
        <div className={cx('flex flex-col gap-1.5 rounded-10 border p-3', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')}>
          <span className={cx('text-[10.5px] font-medium', dark ? 'text-white/55' : 'text-ink-3')}>Placed by department</span>
          <div className="flex h-[88px] items-end gap-2">
            {bars.map(([d, v], i) => (
              <div key={d} className="flex flex-1 flex-col items-center gap-1">
                <span className="l-bar w-full rounded-t-[4px]" style={{ height: `${v * 100}%`, background: '#1d5d52', transitionDelay: `${200 + i * 90}ms` }} />
                <span className={cx('text-[9.5px]', dark ? 'text-white/50' : 'text-ink-4')}>{d}</span>
              </div>
            ))}
          </div>
        </div>
        {!compact && (
          <div className={cx('flex flex-col gap-1.5 rounded-10 border p-3', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')}>
            <span className={cx('text-[10.5px] font-medium', dark ? 'text-white/55' : 'text-ink-3')}>Offers over the season</span>
            <svg viewBox="0 0 300 96" className="h-[88px] w-full" preserveAspectRatio="none" aria-hidden="true">
              {[22, 50, 78].map((y) => (
                <line key={y} x1="0" x2="300" y1={y} y2={y} stroke={dark ? 'rgba(255,255,255,.08)' : '#efeeea'} />
              ))}
              <path d={`${line} L300 96 L0 96Z`} fill="#2a78d6" opacity="0.12" />
              <path d={line} className="l-draw" fill="none" stroke="#2a78d6" strokeWidth="2.2" strokeLinecap="round" />
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}

/** Hall booking → Schedule: halls × sessions, free / yours / others / ended. */
export function MockSchedule({ dark }: { dark?: boolean }) {
  const halls = ['Main Auditorium', 'Mini Auditorium', 'Seminar Hall A', 'Library Hall', 'Computer Lab 1'];
  const slots = ['9 AM', '10 AM', '11:15', '12:15', '2 PM', '3 PM', '4 PM'];
  // 0 free · 1 yours · 2 others · 3 ended
  const grid = [
    [3, 3, 0, 0, 2, 2, 0],
    [3, 1, 1, 0, 0, 0, 2],
    [3, 0, 2, 2, 0, 1, 1],
    [3, 3, 0, 0, 0, 0, 0],
    [3, 2, 2, 0, 1, 0, 0],
  ];
  const look = (v: number) => (v === 1 ? 'bg-[#DCE7FD] text-[#1D4ED8]' : v === 2 ? 'bg-[#FBE2DF] text-[#A42D22]' : v === 3 ? (dark ? 'bg-white/5 text-white/30' : 'bg-[#EEEFF1] text-ink-4') : dark ? 'bg-emerald-400/10 text-emerald-300' : 'bg-[#EAF7EF] text-[#1F7A4D]');
  return (
    <div className={cx('p-3', dark ? 'bg-[#101115]' : 'bg-[#f7f6f3]')}>
      <div className={cx('mb-2 flex items-center gap-3 text-[10.5px]', dark ? 'text-white/55' : 'text-ink-3')}>
        <b className={cx('text-12 font-semibold', dark ? 'text-white' : 'text-ink')}>Tomorrow · Mon 2 Nov</b>
        {[
          ['Free', '#B9E2C8'],
          ['Booked by you', '#7FA6EC'],
          ['Booked by others', '#E9A39A'],
          ['Ended', '#D5D9DF'],
        ].map(([l, c]) => (
          <span key={l} className="inline-flex items-center gap-1">
            <i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: c }} />
            {l}
          </span>
        ))}
      </div>
      <div className={cx('grid gap-[3px] rounded-10 border p-[3px]', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')} style={{ gridTemplateColumns: '110px repeat(7, minmax(0, 1fr))' }}>
        <span />
        {slots.map((s) => (
          <span key={s} className={cx('px-1 py-1 text-center text-[9.5px] font-medium', dark ? 'text-white/45' : 'text-ink-4')}>
            {s}
          </span>
        ))}
        {halls.map((h, r) => (
          <Fragment key={h}>
            <span className={cx('flex items-center truncate px-1.5 text-[10.5px] font-medium', dark ? 'text-white/80' : 'text-ink')}>{h}</span>
            {grid[r]!.map((v, c) => (
              <span key={`${r}-${c}`} className={cx('l-pop flex h-7 items-center justify-center rounded-[5px] text-[9px] font-semibold', look(v))} style={{ transitionDelay: `${120 + (r * 7 + c) * 28}ms` }}>
                {v === 1 ? 'Yours' : v === 2 ? 'Booked' : ''}
              </span>
            ))}
          </Fragment>
        ))}
      </div>
    </div>
  );
}

/** A drive's pipeline: eligible → invited → accepted → rounds → selected, with faces moving through. */
export function MockPipeline({ dark }: { dark?: boolean }) {
  const stages = [
    ['Eligible', 250],
    ['Invited', 232],
    ['Accepted', 196],
    ['Round 1 · Aptitude', 118],
    ['Round 2 · Technical', 64],
    ['Selected', 36],
  ] as const;
  return (
    <div className={cx('flex flex-col gap-2 p-3', dark ? 'bg-[#101115]' : 'bg-[#f7f6f3]')}>
      <div className={cx('flex items-center gap-2 rounded-10 border px-3 py-2', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')}>
        <span className="h-8 w-8 rounded-8 bg-[#b5602a]" aria-hidden="true" />
        <span className="flex flex-col leading-tight">
          <b className="text-12 font-semibold">Thamirabarani Technologies</b>
          <span className={cx('text-[10px]', dark ? 'text-white/50' : 'text-ink-4')}>Software Engineer · ₹3.6 L · 3 rounds · 25 Oct</span>
        </span>
        <span className="ml-auto rounded-full bg-[#1baf7a]/15 px-2 py-0.5 text-[10px] font-semibold text-[#1a8a62]">Completed</span>
      </div>
      <div className={cx('flex flex-col gap-1.5 rounded-10 border p-3', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')}>
        {stages.map(([label, n], i) => (
          <div key={label} className="grid grid-cols-[112px_1fr_36px] items-center gap-2">
            <span className={cx('truncate text-[10.5px]', dark ? 'text-white/70' : 'text-ink-2')}>{label}</span>
            <span className="relative h-4 overflow-hidden rounded-[4px]" style={{ background: dark ? 'rgba(255,255,255,.06)' : '#f1f0ec' }}>
              <span className="l-hbar absolute inset-y-0 left-0 rounded-[4px]" style={{ width: `${(n / 250) * 100}%`, background: i === stages.length - 1 ? '#1baf7a' : '#1d5d52', opacity: 1 - i * 0.1, transitionDelay: `${150 + i * 120}ms` }} />
            </span>
            <b className="num text-right text-[11px] font-semibold">{n}</b>
          </div>
        ))}
        <div className="mt-1 flex items-center gap-1">
          {Array.from({ length: 8 }, (_, i) => (
            <Avatar key={i} i={i} size={20} className="l-pop -ml-1 border-2 border-white first:ml-0" />
          ))}
          <span className={cx('ml-2 text-[10px]', dark ? 'text-white/50' : 'text-ink-4')}>+28 selected · offers sent</span>
        </div>
      </div>
    </div>
  );
}

/** Hall booking → a booking's readiness: duties ticked by the people on them, and a note from the booker. */
export function MockReadiness({ dark }: { dark?: boolean }) {
  const duties = [
    ['Cleaning', 'Ms. Lakshmi S.', 'Clean and set up for 180 people', true],
    ['Projector', 'Mr. Murugan A.', 'Set up and test the projector', true],
    ['Mic & sound', 'Mr. Prakash R.', '4 mics, sound check', true],
    ['Extra chairs', 'Ms. Selvi T.', 'Put out 40 extra chairs', false],
    ['Security', 'Mr. Velu D.', 'Open the hall by 8:30 AM', false],
  ] as const;
  return (
    <div className={cx('flex flex-col gap-2 p-3', dark ? 'bg-[#101115]' : 'bg-[#f7f6f3]')}>
      <div className={cx('flex items-center gap-2 rounded-10 border px-3 py-2', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')}>
        <span className="flex h-9 w-9 flex-col items-center justify-center rounded-8 bg-ink text-white" aria-hidden="true">
          <b className="text-[12px] leading-none">14</b>
          <span className="text-[7.5px] uppercase">Nov</span>
        </span>
        <span className="flex flex-col leading-tight">
          <b className="text-12 font-semibold">Founders’ Day · Mini Auditorium</b>
          <span className={cx('text-[10px]', dark ? 'text-white/50' : 'text-ink-4')}>9:00 AM – 12:15 PM · FN · booked by Dr. Meena K. · approved by the in-charge</span>
        </span>
        <span className="ml-auto l-pop rounded-full bg-[#1d5d52] px-2 py-0.5 text-[10px] font-semibold text-white" style={{ transitionDelay: '900ms' }}>
          3 of 5 ready
        </span>
      </div>
      <ul className={cx('flex flex-col divide-y rounded-10 border', dark ? 'divide-white/8 border-white/8 bg-white/4' : 'divide-ink/6 border-ink/8 bg-white')}>
        {duties.map(([job, who, task, done], i) => (
          <li key={job} className="flex items-center gap-2.5 px-3 py-2">
            <span className={cx('l-tick flex h-5 w-5 items-center justify-center rounded-full', done ? 'bg-[#1baf7a] text-white' : dark ? 'border border-white/20' : 'border border-ink/15')} style={{ transitionDelay: `${200 + i * 140}ms` }} aria-hidden="true">
              {done && (
                <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2.5 6.5 5 9l4.5-6" />
                </svg>
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="flex items-center gap-1.5 text-[11px]">
                <b className="font-semibold">{job}</b>
                <span className={dark ? 'text-white/50' : 'text-ink-4'}>{who}</span>
              </span>
              <span className={cx('truncate text-[10px]', dark ? 'text-white/55' : 'text-ink-3')}>{task}</span>
            </span>
            <span className={cx('text-[10px] font-medium', done ? 'text-[#1a8a62]' : dark ? 'text-white/40' : 'text-ink-4')}>{done ? 'Ready' : 'By 8:30 AM'}</span>
          </li>
        ))}
      </ul>
      <div className={cx('l-pop flex items-center gap-2 rounded-10 border px-3 py-2 text-[10.5px]', dark ? 'border-white/8 bg-white/4 text-white/70' : 'border-ink/8 bg-white text-ink-2')} style={{ transitionDelay: '1100ms' }}>
        <Avatar i={2} size={20} />
        <span>
          <b className="font-semibold">Note to the team:</b> “Keep 20 chairs near the stage for the awards.”
        </span>
        <span className="ml-auto rounded-full bg-[#1d5d52]/10 px-2 py-0.5 font-medium text-[#154a41]">Sent · 5 people</span>
      </div>
    </div>
  );
}

/** Platform → Onboarding: the three steps, with the plan cards of Step 2. */
export function MockOnboarding({ dark }: { dark?: boolean }) {
  const steps = ['College details', 'Plan, modules & features', 'Admin login'];
  const plans = [
    ['Starter', '₹60', 'Placement'],
    ['Standard', '₹60', 'Placement · Hall booking'],
    ['Premium', '₹180', 'Every module'],
  ] as const;
  return (
    <div className={cx('flex flex-col gap-3 p-3', dark ? 'bg-[#101115]' : 'bg-[#f7f6f3]')}>
      <ol className="flex items-center gap-2">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-1 items-center gap-2">
            <span className={cx('l-pop flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10.5px] font-semibold', i < 2 ? 'bg-ink text-white' : dark ? 'border border-white/25 text-white/70' : 'border border-ink/25 text-ink-2')} style={{ transitionDelay: `${i * 160}ms` }}>
              {i < 2 ? '✓' : 3}
            </span>
            <span className={cx('truncate text-[10.5px] font-medium', dark ? 'text-white/75' : 'text-ink-2')}>{s}</span>
            {i < 2 && <span className={cx('h-px flex-1', dark ? 'bg-white/15' : 'bg-ink/15')} />}
          </li>
        ))}
      </ol>
      <div className="grid grid-cols-3 gap-2">
        {plans.map(([name, price, mods], i) => (
          <div key={name} className={cx('l-pop flex flex-col gap-1 rounded-10 border p-2.5', i === 1 ? 'border-ink bg-ink text-white' : dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')} style={{ transitionDelay: `${400 + i * 120}ms` }}>
            <span className="flex items-center justify-between text-[11px] font-semibold">
              {name}
              {i === 1 && <span className="rounded-full bg-white/20 px-1.5 text-[8.5px]">Most chosen</span>}
            </span>
            <b className="text-[15px] font-semibold">
              {price}
              <span className="text-[9px] font-normal opacity-70"> / student / yr</span>
            </b>
            <span className={cx('text-[9.5px]', i === 1 ? 'text-white/70' : dark ? 'text-white/50' : 'text-ink-4')}>{mods}</span>
          </div>
        ))}
      </div>
      <div className={cx('l-pop grid grid-cols-2 gap-2 rounded-10 border p-2.5 text-[10.5px]', dark ? 'border-white/8 bg-white/4' : 'border-ink/8 bg-white')} style={{ transitionDelay: '900ms' }}>
        <span className="flex flex-col gap-0.5">
          <span className={dark ? 'text-white/50' : 'text-ink-4'}>Login email</span>
          <b className="font-medium">admin@yourcollege.edu.in</b>
        </span>
        <span className="flex flex-col gap-0.5">
          <span className={dark ? 'text-white/50' : 'text-ink-4'}>Temporary password</span>
          <b className="font-jet font-medium tracking-wider">dgvq-pDkY-b9@</b>
        </span>
      </div>
    </div>
  );
}
