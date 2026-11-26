'use client';

/**
 * A course's certification (course details → Assessments → Common assessments → Certification): its one certification
 * test, at the foot of the course outline, and — when the course gives one (Generate certificate) — a certificate for the
 * students who pass it.
 *   CertificationPage: the outline's Certification, on the right. Staff: Create assessment (no test yet), then the test's
 *     workspace (its questions), and Preview certificate — a sample. A student: their certificate once they've passed,
 *     and the test itself (its instructions and Start).
 *   CertificateArt: the certificate, drawn as an SVG (A4 landscape) in system fonts, so the picture downloaded
 *     (downloadCertificate, a PNG) is the one on screen.
 * A first version: one design, the student's name, the course, the score and the date; no signatures but a drawn one.
 */
import { useQuery } from '@tanstack/react-query';
import { forwardRef, useId, useRef, useState, type ReactNode } from 'react';
import { Button, Dialog, EmptyState, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { Icon } from '@/lib/icons';
import { type ActivityDetail, type ActivityItem, type MySubmission } from '@/lib/lms';
import { useMe } from '@/lib/session';

const W = 1123;
const H = 794;
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "'Segoe UI', Arial, Helvetica, sans-serif";

export type CertificateData = {
  name: string;
  course: string;
  code: string;
  college: string | null;
  /** When it was earned, as words ("16 November 2026"). */
  date: string;
  score: number | null;
  total: number | null;
  id: string;
  /** A sample (staff's preview): marked SAMPLE across it. */
  sample?: boolean;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const dateWords = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });

/** A sample certificate for a course — what a student who passes gets, with a made-up name and score. */
export const sampleCertificate = (course: { title: string; code: string }, college: string | null): CertificateData => ({
  name: 'Student Name',
  course: course.title || 'Course name',
  code: course.code || 'CODE',
  college,
  date: dateWords(new Date()),
  score: 18,
  total: 20,
  id: `KAL-${course.code || 'CODE'}-SAMPLE`,
  sample: true,
});

/** The certificate, as an SVG — the same drawing on screen and in the PNG downloaded. */
export const CertificateArt = forwardRef<SVGSVGElement, { data: CertificateData }>(function CertificateArt({ data }, ref) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const gold = `kc-gold-${uid}`;
  const dots = `kc-dots-${uid}`;
  const cx = W / 2;
  const nameSize = data.name.length > 30 ? 34 : data.name.length > 22 ? 40 : 46;
  const courseSize = data.course.length > 44 ? 20 : data.course.length > 32 ? 24 : 28;
  const pct = data.score !== null && data.total ? Math.round((data.score / data.total) * 100) : null;
  return (
    <svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`Certificate — ${data.name}, ${data.course}`} className="block h-auto w-full">
      <defs>
        <linearGradient id={gold} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#C8A75B" />
          <stop offset="0.5" stopColor="#E9D49A" />
          <stop offset="1" stopColor="#B88F3F" />
        </linearGradient>
        <pattern id={dots} width="22" height="22" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#1d5d52" opacity="0.07" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="#FBFAF6" />
      <rect width={W} height={H} fill={`url(#${dots})`} />
      {/* The frame: the course green, a gold line inside it, a fine one inside that; gold diamonds on its corners. */}
      <rect x="22" y="22" width={W - 44} height={H - 44} fill="none" stroke="#1d5d52" strokeWidth="8" />
      <rect x="40" y="40" width={W - 80} height={H - 80} fill="none" stroke={`url(#${gold})`} strokeWidth="2" />
      <rect x="48" y="48" width={W - 96} height={H - 96} fill="none" stroke="#1d5d52" strokeOpacity="0.25" strokeWidth="1" />
      {[
        [40, 40],
        [W - 40, 40],
        [40, H - 40],
        [W - 40, H - 40],
      ].map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x! - 7} y={y! - 7} width="14" height="14" transform={`rotate(45 ${x} ${y})`} fill={`url(#${gold})`} />
      ))}
      {data.sample && (
        <text x={cx} y="470" textAnchor="middle" fontFamily={SANS} fontSize="150" fontWeight="800" fill="#1d5d52" opacity="0.06" transform={`rotate(-18 ${cx} 430)`}>
          SAMPLE
        </text>
      )}
      {/* Who gives it: the Kalvi mark and the college. */}
      <rect x={cx - 20} y="84" width="40" height="40" rx="10" fill="#17181b" />
      <text x={cx} y="111" textAnchor="middle" fontFamily={SANS} fontSize="20" fontWeight="700" fill="#ffffff">
        K
      </text>
      <text x={cx} y="152" textAnchor="middle" fontFamily={SANS} fontSize="13" letterSpacing="3" fill="#6b6f76">
        {(data.college || 'Kalvi').toUpperCase()}
      </text>
      <text x={cx} y="216" textAnchor="middle" fontFamily={SERIF} fontSize="50" letterSpacing="8" fill="#154a41">
        CERTIFICATE
      </text>
      <text x={cx} y="249" textAnchor="middle" fontFamily={SANS} fontSize="15" letterSpacing="6" fill="#B88F3F">
        OF ACHIEVEMENT
      </text>
      <text x={cx} y="306" textAnchor="middle" fontFamily={SERIF} fontStyle="italic" fontSize="17" fill="#45484f">
        This is to certify that
      </text>
      <text x={cx} y="370" textAnchor="middle" fontFamily={SERIF} fontSize={nameSize} fill="#17181b">
        {data.name}
      </text>
      <line x1={cx - 250} x2={cx + 250} y1="392" y2="392" stroke={`url(#${gold})`} strokeWidth="1.5" />
      <text x={cx} y="430" textAnchor="middle" fontFamily={SANS} fontSize="16" fill="#45484f">
        has successfully passed the certification assessment of
      </text>
      <text x={cx} y="474" textAnchor="middle" fontFamily={SANS} fontSize={courseSize} fontWeight="600" fill="#1d5d52">
        {data.course}
      </text>
      <text x={cx} y="506" textAnchor="middle" fontFamily={SANS} fontSize="14" fill="#6b6f76">
        {data.code}
        {data.score !== null && data.total ? `  ·  Score ${round2(data.score)} / ${round2(data.total)}${pct !== null ? `  ·  ${pct}%` : ''}` : ''}
      </text>
      {/* The date on the left, the seal in the middle, the instructor's signature on the right. */}
      <text x="250" y="640" textAnchor="middle" fontFamily={SERIF} fontSize="18" fill="#17181b">
        {data.date}
      </text>
      <line x1="150" x2="350" y1="655" y2="655" stroke="#17181b" strokeOpacity="0.35" />
      <text x="250" y="676" textAnchor="middle" fontFamily={SANS} fontSize="12" letterSpacing="2" fill="#6b6f76">
        DATE
      </text>
      <g transform={`translate(${cx} 640)`}>
        <circle r="48" fill="#1d5d52" />
        <circle r="41" fill="none" stroke={`url(#${gold})`} strokeWidth="2" />
        <circle r="35" fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="2 3" />
        <text y="-6" textAnchor="middle" fontFamily={SANS} fontSize="10" letterSpacing="2" fill="#E9D49A">
          KALVI
        </text>
        <text y="12" textAnchor="middle" fontFamily={SERIF} fontSize="15" fontWeight="700" fill="#ffffff">
          CERTIFIED
        </text>
      </g>
      <path d="M 818 642 c 14 -30 30 -32 26 -6 c -3 20 12 -24 26 -14 c 10 8 -2 16 16 2 c 12 -10 22 -8 32 2" fill="none" stroke="#154a41" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="773" x2="973" y1="655" y2="655" stroke="#17181b" strokeOpacity="0.35" />
      <text x="873" y="676" textAnchor="middle" fontFamily={SANS} fontSize="12" letterSpacing="2" fill="#6b6f76">
        COURSE INSTRUCTOR
      </text>
      <text x={cx} y="732" textAnchor="middle" fontFamily={SANS} fontSize="11" letterSpacing="1" fill="#8a8e95">
        Certificate ID {data.id}
      </text>
    </svg>
  );
});

/** The certificate as a PNG file (twice its size, for print): drawn from the SVG on screen. */
export async function downloadCertificate(svg: SVGSVGElement, fileName: string) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute('class');
  copy.removeAttribute('style');
  copy.setAttribute('width', String(W));
  copy.setAttribute('height', String(H));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    await new Promise<void>((done, fail) => {
      img.onload = () => done();
      img.onerror = () => fail(new Error('The certificate couldn’t be drawn — try again'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = W * 2;
    canvas.height = H * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser can’t draw the certificate');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!png) throw new Error('The certificate couldn’t be saved — try again');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(png);
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A certificate in a window: the certificate, and Download (a PNG). */
export function CertificateDialog({ data, onClose }: { data: CertificateData; onClose: () => void }) {
  const art = useRef<SVGSVGElement>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const download = async () => {
    if (!art.current) return;
    setBusy(true);
    try {
      await downloadCertificate(art.current, `${data.sample ? 'Sample certificate' : 'Certificate'} - ${data.code} - ${data.name}.png`.replace(/[\\/:*?"<>|]+/g, ' '));
    } catch (e) {
      toast({ message: (e as Error).message, tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      confirmDiscard={false}
      width={920}
      title={data.sample ? 'Sample certificate' : 'Your certificate'}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" icon="download" loading={busy} onClick={() => void download()}>
            Download
          </Button>
        </>
      }
    >
      <div className="overflow-hidden rounded-8 border border-card shadow-sheet">
        <CertificateArt ref={art} data={data} />
      </div>
    </Dialog>
  );
}

/**
 * How a student did on the certification test: their best marked try, and whether it reaches the pass mark (the test's
 * own — or, with none set, half its marks). Marks not out yet (results not open): no try counts.
 */
export function useCertificateResult(activityId: string | null) {
  const q = useQuery({ queryKey: ['lms', 'activity', activityId], queryFn: () => api.get<ActivityDetail>(`/lms/activities/${activityId}`), enabled: !!activityId });
  const d = q.data;
  const subs = d?.student?.submissions ?? [];
  let best: MySubmission | null = null;
  for (const s of subs) if (s.score !== null && (!best || s.score > (best.score ?? 0))) best = s;
  const total = d ? round2(d.activity.total) : 0;
  const pass = d ? (d.activity.grading.pass ?? total / 2) : 0;
  return { loading: q.isLoading, handedIn: subs.length > 0, best, total, pass, passed: !!best && total > 0 && (best.score ?? 0) >= pass };
}

/** A student's certificate on the Certification page: ready (View certificate), or what's still needed for it. */
function MyCertificate({ test, course }: { test: ActivityItem; course: { title: string; code: string } }) {
  const me = useMe().data;
  const r = useCertificateResult(test.id);
  const [open, setOpen] = useState(false);
  if (r.loading || !r.handedIn) return null;
  if (!r.passed || !r.best)
    return (
      <p className="flex items-center gap-2 rounded-10 border border-card bg-white px-4 py-3 text-13 text-ink-2">
        <Icon name="cap" size={16} className="shrink-0 text-ink-3" />
        {r.best ? `Not passed yet — ${round2(r.pass)} of ${r.total} gets you the certificate.` : 'Your certificate shows here once your result is out.'}
      </p>
    );
  const data: CertificateData = {
    name: me?.user.name ?? 'Student',
    course: course.title,
    code: course.code,
    college: me?.college?.name ?? null,
    date: dateWords(new Date(r.best.submittedAt)),
    score: r.best.score,
    total: r.total,
    id: `KAL-${course.code}-${r.best.id.slice(-6).toUpperCase()}`,
  };
  return (
    <section aria-label="Your certificate" className="flex flex-wrap items-center gap-4 rounded-12 border border-[#BFD9CF] bg-accent-row px-4 py-3.5">
      <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-white">
        <Icon name="cap" size={20} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-15 font-semibold text-ink">Your certificate is ready</p>
        <p className="num text-13 text-ink-3">
          Passed with {round2(r.best.score ?? 0)} / {r.total} · {data.date}
        </p>
      </div>
      <Button variant="primary" icon="eye" onClick={() => setOpen(true)}>
        View certificate
      </Button>
      {open && <CertificateDialog data={data} onClose={() => setOpen(false)} />}
    </section>
  );
}

/**
 * The outline's Certification, on the right: its heading; staff Preview certificate (a sample) and — no test yet — Create
 * assessment; a student their certificate (MyCertificate). Then `children`: the test (staff its workspace, a student its
 * instructions and Start).
 */
export function CertificationPage({
  course,
  test,
  staff,
  canCreate,
  couldCreate,
  certificate,
  onCreate,
  children,
}: {
  course: { title: string; code: string };
  /** The certification test, as this person sees it (a draft only staff). */
  test: ActivityItem | null;
  staff: boolean;
  /** Create assessment is on offer (staff who add activities, in Edit mode, with no test yet). */
  canCreate: boolean;
  /** Staff who could create it with Edit mode on. */
  couldCreate: boolean;
  /** The course gives a certificate for passing (course details → Generate certificate). */
  certificate: boolean;
  onCreate: () => void;
  children?: ReactNode;
}) {
  const me = useMe().data;
  const [preview, setPreview] = useState(false);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <h1 className="min-w-0 flex-1 text-[30px] font-semibold leading-[1.15] tracking-[-0.02em] text-ink max-[700px]:text-[24px]">Certification</h1>
        {staff && certificate && (
          <Button icon="eye" onClick={() => setPreview(true)}>
            Preview certificate
          </Button>
        )}
        {canCreate && (
          <Button variant="primary" icon="plus" onClick={onCreate}>
            Create assessment
          </Button>
        )}
      </div>
      {!staff && test && certificate && <MyCertificate test={test} course={course} />}
      {test ? (
        children
      ) : (
        <EmptyState compact title="No certification test yet">
          {staff
            ? canCreate
              ? 'Click “+ Create assessment”, add its questions and publish it. Students who pass it get the course certificate.'
              : couldCreate
                ? 'Turn on Edit mode to create it.'
                : 'The teacher sets the certification test here.'
            : 'The certification test isn’t open yet.'}
        </EmptyState>
      )}
      {preview && <CertificateDialog data={sampleCertificate(course, me?.college?.name ?? null)} onClose={() => setPreview(false)} />}
    </div>
  );
}
