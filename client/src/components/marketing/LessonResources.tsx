'use client';

import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { CountUp } from './LandingMotion';
import './lesson-resources.css';

/** One lesson (Arrays) told through the resources a student opens: PDF, PowerPoint, Word and an animated lesson. */
type Kind = 'pdf' | 'ppt' | 'doc' | 'mp4';
const KIND: Record<Kind, { label: string; color: string; app: string }> = {
  pdf: { label: 'PDF', color: '#e5484d', app: 'PDF reader' },
  ppt: { label: 'PPT', color: '#d4612e', app: 'Slides' },
  doc: { label: 'DOC', color: '#2f6fdb', app: 'Document' },
  mp4: { label: 'MP4', color: '#7c5cf0', app: 'Video' },
};
const files: Array<{ kind: Kind; name: string; meta: string }> = [
  { kind: 'pdf', name: 'Arrays — field guide.pdf', meta: '12 pages · 2.4 MB' },
  { kind: 'ppt', name: 'Arrays explained.pptx', meta: '9 slides · 5.1 MB' },
  { kind: 'doc', name: 'Practice worksheet.docx', meta: '2 pages · 86 KB' },
  { kind: 'mp4', name: 'Array walk — animated lesson.mp4', meta: '2:10 · made in Kalvi studio' },
];
export const lessonFrameCount = files.length;

const marks = [12, 24, 36, 48, 60];
/** The course's resource kinds (client/src/lib/lms.ts RES_KIND, plus web links and written pages). */
const resourceKinds = ['PDF', 'PowerPoint', 'Word', 'Excel', 'Video', 'Audio', 'Image', 'ZIP', 'Web link', 'Written page'];

export function FileBadge({ kind, size = 'md' }: { kind: Kind; size?: 'sm' | 'md' }) {
  return <span className={`kr-badge kr-badge-${size}`} style={{ '--kind': KIND[kind].color } as CSSProperties} aria-hidden="true"><i /><b>{KIND[kind].label}</b></span>;
}

function ArrayBoxes({ active, pointer }: { active?: number; pointer?: boolean }) {
  return <div className="kr-array">{marks.map((value, i) => <span key={value} data-active={active === i}><b>{value}</b><small>{i}</small>{pointer && active === i && <motion.i layoutId="kr-pointer" className="kr-pointer">marks[{i}]</motion.i>}</span>)}</div>;
}

function PdfFrame() {
  return <div className="kr-pdf">
    <div className="kr-doc kr-page kr-page-back" aria-hidden="true" />
    <motion.article className="kr-doc kr-page" initial={{ y: 26, rotate: -1.2, opacity: 0 }} animate={{ y: 0, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 120, damping: 18 }}>
      <header><span>CHAPTER 3 · ARRAYS</span><span>Field guide</span></header>
      <h4>Arrays, explained</h4>
      <p>An array keeps values <mark>side by side, in order</mark>. Every value has an index, and the first index is 0.</p>
      <figure><ArrayBoxes active={3} /><figcaption>Fig 3.1 · Marks stored in an array</figcaption></figure>
      <div className="kr-lines" aria-hidden="true"><i /><i /><i /></div>
      <footer>3</footer>
    </motion.article>
  </div>;
}

function SlidesFrame() {
  const points = ['Every box has an index', 'Indexes start at 0', 'marks[3] gives 48'];
  return <div className="kr-ppt">
    <div className="kr-thumbs" aria-hidden="true">{[1, 2, 3, 4, 5].map(n => <span key={n} data-active={n === 4}><small>{n}</small><i /><i /></span>)}</div>
    <motion.div className="kr-doc kr-slide" initial={{ scale: 0.94, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}>
      <span className="kr-slide-kicker">ARRAYS · 04</span>
      <h4>Index in. Value out.</h4>
      <ul>{points.map((point, i) => <motion.li key={point} initial={{ x: -18, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.35 + i * 0.32 }}>{point}</motion.li>)}</ul>
      <motion.div className="kr-slide-visual" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.3 }}><ArrayBoxes active={3} pointer /></motion.div>
    </motion.div>
  </div>;
}

function Typed({ text, delay }: { text: string; delay: number }) {
  return <span className="kr-answer">{text.split('').map((ch, i) => <motion.span key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: delay + i * 0.06, duration: 0.01 }}>{ch}</motion.span>)}</span>;
}
function WordFrame() {
  return <div className="kr-word">
    <div className="kr-doc kr-ribbon" aria-hidden="true"><b>B</b><i>I</i><u>U</u><span>Heading 1</span><span>Normal</span><span className="kr-ribbon-list">≡</span></div>
    <motion.article className="kr-doc kr-page kr-sheet" initial={{ y: 22, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
      <h4>Practice worksheet · Arrays</h4>
      <small className="kr-sheet-meta">Name: Kalvi Student &nbsp;·&nbsp; Roll no: 21CS042</small>
      <ol>
        <li>What is stored at <code>marks[3]</code>? <Typed text="48" delay={0.6} /></li>
        <li>Which index holds 12? <Typed text="0" delay={1.3} /></li>
        <li>Write a loop that prints every mark.
          <motion.pre initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.9 }}><code><b>for</b> mark <b>in</b> marks:{'\n'}    print(mark)</code></motion.pre>
        </li>
      </ol>
    </motion.article>
  </div>;
}

function AnimationFrame() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setI(n => (n + 1) % (marks.length + 1)), 650);
    return () => window.clearInterval(timer);
  }, []);
  const done = i >= marks.length;
  const total = marks.slice(0, Math.min(i + 1, marks.length)).reduce((a, b) => a + b, 0);
  return <motion.div className="kr-doc kr-video" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.45 }}>
    <div className="kr-video-stage">
      <code className="kr-video-code"><b>for</b> mark <b>in</b> marks: total += mark</code>
      <ArrayBoxes active={done ? undefined : i} pointer />
      <div className="kr-video-vars"><span>mark = <b>{done ? '—' : marks[i]}</b></span><span>total = <motion.b key={total} initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }}>{total}</motion.b></span></div>
      <span className="kr-studio-chip">Made in Kalvi animation studio</span>
    </div>
    <div className="kr-video-bar" aria-hidden="true"><span className="kr-play">▶</span><span className="kr-time">0:42 / 2:10</span><span className="kr-scrub"><i /></span><span className="kr-cc">CC</span></div>
  </motion.div>;
}

const frames: ReactNode[] = [<PdfFrame key="pdf" />, <SlidesFrame key="ppt" />, <WordFrame key="doc" />, <AnimationFrame key="mp4" />];
const toolbars = [
  ['‹', '3 / 12', '›', '100%'],
  ['Slide 4 of 9', '▶ Present'],
  ['Page 1 of 2', 'Print layout'],
  ['1080p', 'Captions on'],
];

type Props = { step: number; playing: boolean; select: (i: number) => void; pause: () => void; resume: () => void; replay: () => void };
export function LessonResources({ step, playing, select, pause, resume, replay }: Props) {
  const file = files[step]!;
  return <MotionConfig reducedMotion="user"><div className="kr">
    <div className="kj-panel-top"><span><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1Zm0 0v15" /></svg> Programming foundations <span className="kr-crumb">/ Lesson 3 · Arrays</span></span><span className="kj-preview-badge">STUDENT VIEW · SAMPLE COURSE</span></div>
    <div className="kr-body">
      <aside className="kr-files" aria-label="Lesson resources">
        <span className="kr-files-title">LESSON RESOURCES</span>
        {files.map((item, i) => <button type="button" key={item.name} aria-pressed={step === i} data-seen={i < step} onClick={() => select(i)} style={{ '--kind': KIND[item.kind].color } as CSSProperties}>
          <FileBadge kind={item.kind} />
          <span><strong>{item.name}</strong><small>{item.meta}</small></span>
          {step === i && playing && <i className="kr-file-progress" key={step} />}
        </button>)}
      </aside>
      <div className="kr-viewer" style={{ '--kind': KIND[file.kind].color } as CSSProperties}>
        <div className="kr-toolbar"><span><FileBadge kind={file.kind} size="sm" /><b>{file.name}</b></span><span>{toolbars[step]!.map(item => <em key={item}>{item}</em>)}</span></div>
        <div className="kr-stage">
          <AnimatePresence mode="wait">
            <motion.div key={step} className="kr-frame" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, y: -14, transition: { duration: 0.22 } }}>{frames[step]}</motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
    <div className="kr-kinds">
      <span className="kr-kinds-count"><CountUp to={resourceKinds.length} className="kr-kinds-number" /><span>resource kinds</span></span>
      <div>{resourceKinds.map(name => <span key={name}>{name}</span>)}</div>
    </div>
    <div className="kj-story-controls"><span>Animated product walkthrough · sample lesson</span><div><button type="button" onClick={playing ? pause : step > 0 ? replay : resume}>{playing ? 'Pause' : 'Play walkthrough'}</button><button type="button" onClick={replay} aria-label="Replay the lesson walkthrough">↻</button></div></div>
  </div></MotionConfig>;
}
