'use client';

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import './product-journeys.css';
import { useStory } from './useStory';
import { LessonResources, lessonFrameCount } from './LessonResources';

type SymbolName = 'hall' | 'check' | 'book' | 'code' | 'send' | 'people' | 'bell' | 'calendar' | 'play' | 'pause' | 'replay' | 'file' | 'slides' | 'chart' | 'target' | 'shield' | 'spark' | 'download';
function Symbol({ name, size = 20 }: { name: SymbolName; size?: number }) {
  const shapes: Record<SymbolName, ReactNode> = {
    hall: <path d="M4 21V7l8-4 8 4v14M2 21h20M9 21v-6h6v6M8 8v2m8-2v2" />,
    check: <path d="m5 12 4 4L19 6" />,
    book: <path d="M12 5C8 2 3 4 3 4v15s5-2 9 1c4-3 9-1 9-1V4s-5-2-9 1Zm0 0v15" />,
    code: <path d="m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 20" />,
    send: <path d="m3 3 19 8-9 3-3 8L3 3Zm0 0 10 11" />,
    people: <><circle cx="9" cy="8" r="3" /><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-16a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v2" /></>,
    bell: <path d="M5 17v-7a7 7 0 0 1 14 0v7l2 2H3l2-2Zm5 5h4" />,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M7 3v4m10-4v4M3 11h18m-14 4h3m4 0h3m-10 3h3" /></>,
    play: <path d="m9 5 11 7-11 7V5Z" />,
    pause: <path d="M9 5v14M16 5v14" />,
    replay: <path d="M20 7v5h-5M4 17v-5h5M6 6a8 8 0 0 1 13 3M5 15a8 8 0 0 0 13 3" />,
    file: <><path d="M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 12h8m-8 4h5" /></>,
    slides: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 17v5m-5 0 5-3 5 3M7 12l3-3 3 2 4-4" /></>,
    chart: <path d="M4 3v18h18M8 17v-5m5 5V8m5 9V4" />,
    target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
    shield: <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" /><path d="m8 12 3 3 5-6" /></>,
    spark: <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z" />,
    download: <path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[name]}</svg>;
}

type Story = ReturnType<typeof useStory>;
function StoryControls({ story, label }: { story: Story; label: string }) {
  return <div className="kj-story-controls"><span>Animated product walkthrough · sample data</span><div><button type="button" onClick={story.playing ? story.pause : story.finished ? story.replay : story.resume} aria-label={`${story.playing ? 'Pause' : 'Play'} ${label}`}><Symbol name={story.playing ? 'pause' : 'play'} size={14} />{story.playing ? 'Pause' : 'Play walkthrough'}</button><button type="button" onClick={story.replay} aria-label={`Replay ${label}`}><Symbol name="replay" size={14} /></button></div></div>;
}
function Intro({ label, title, accent, children }: { label: string; title: string; accent: string; children: ReactNode }) {
  return <div className="kj-intro"><span className="kj-label">{label}</span><h2>{title}<br /><span>{accent}</span></h2><p>{children}</p></div>;
}
function Details({ label, items }: { label: string; items: Array<{ icon: SymbolName; title: string; body: string }> }) {
  return <details className="kt-detail"><summary>{label}</summary><div className="kj-details">{items.map(item => <div key={item.title}><span><Symbol name={item.icon} /></span><h3>{item.title}</h3><p>{item.body}</p></div>)}</div></details>;
}

const hallStages = ['Find a space', 'Send request', 'Get approval', 'Notify the team', 'Mark ready', 'Close the loop'];
const hallMessages = [
  ['Find the right space.', 'A hall, a date, a session. See where your next gathering belongs.'],
  ['Your request is on its way.', 'The event, selected session and requirements move to the hall’s approval queue.'],
  ['The right people decide.', 'The hall in-charge reviews the request through the configured approval chain.'],
  ['Everyone knows their part.', 'The approved booking appears on the schedule and the hall team sees its duties.'],
  ['A ready space. A calmer day.', 'Cleaning, AV, air conditioning and security mark their own tasks ready.'],
  ['An event ends. The record stays.', 'After-event duties close the loop. Booking history and reports keep the full picture.'],
];
export function HallBookingJourney() {
  const story = useStory(6, 2200);
  const [day, setDay] = useState(25);
  const [session, setSession] = useState('Forenoon');
  const [requirements, setRequirements] = useState(['Projector', 'Audio']);
  const stage = story.step;
  const message = hallMessages[stage]!;
  return <section className="kj-section kj-hall" id="hall-booking"><div className="k-container">
    <Intro label="HALL BOOKING" title="Book the auditorium." accent="Watch the team get it ready.">Choose a session and equipment as the requester. Follow the booking to the hall manager for approval, then see the support team prepare and reset the room.</Intro>
    <div ref={story.ref} className="kj-story-panel" data-stage={stage}>
      <div className="kj-panel-top"><span><Symbol name="hall" /> Hall booking, in motion</span><span className="kj-preview-badge">INTERACTIVE WALKTHROUGH</span></div>
      <div className="kj-step-rail">{hallStages.map((name, i) => <button type="button" key={name} aria-pressed={stage === i} onClick={() => story.select(i)} data-done={stage > i}><i>{stage > i ? <Symbol name="check" size={13} /> : <Symbol name={(['hall', 'send', 'shield', 'bell', 'check', 'chart'] as const)[i]!} size={14} />}</i><span>{name}</span></button>)}</div>
      <div className="kj-hall-canvas">
        <div className="kj-booking-form"><span className="kj-mini-label">BOOKING REQUEST</span><div className="kj-auditorium" aria-hidden="true"><div className="kj-auditorium-stage">AUDITORIUM STAGE</div><div>{Array.from({ length: 32 }, (_, i) => <i key={i} style={{ '--seat-delay': `${i * 20}ms` } as CSSProperties} />)}</div><span>250 seats · Projector · Audio · AC</span></div><h3>Main auditorium</h3><p>Innovation workshop</p><div className="kj-date-picker" aria-label="Sample booking date">{[23, 24, 25, 26, 27].map((value, i) => <button type="button" key={value} aria-pressed={day === value} onClick={() => { setDay(value); story.select(0); }}><small>{['MON', 'TUE', 'WED', 'THU', 'FRI'][i]}</small><strong>{value}</strong></button>)}</div><span className="kj-field-label">Your session</span><div className="kj-option-row">{['Forenoon', 'Afternoon', 'Full day'].map(value => <button type="button" key={value} aria-pressed={session === value} onClick={() => { setSession(value); story.select(0); }}>{value}</button>)}</div><span className="kj-field-label">Equipment</span><div className="kj-requirements">{['Projector', 'Audio', 'AC'].map(value => <button type="button" key={value} aria-pressed={requirements.includes(value)} onClick={() => { setRequirements(current => current.includes(value) ? current.filter(item => item !== value) : [...current, value]); story.select(0); }}><i>{requirements.includes(value) && <Symbol name="check" size={10} />}</i>{value}</button>)}</div><button type="button" className="kj-action" onClick={story.replay}><Symbol name="play" size={14} /> Book this hall · watch the flow</button><span className="kj-demo-note">Illustration only. No real reservation is made.</span></div>
        <div className="kj-hall-system"><div className="kj-system-caption"><span>ONE REQUEST. THE WHOLE CAMPUS IN SYNC.</span><span className="kj-stage-status">{stage === 0 ? 'Ready to begin' : stage < 5 ? 'Workflow in progress' : 'Journey complete'}</span></div><div className="kj-hall-network" data-stage={stage}>
          <svg viewBox="0 0 600 420" preserveAspectRatio="none" aria-hidden="true"><path d="M150 100H450V320H150V100" /><path className="kj-network-flow" d="M150 100H450V320H150" /></svg>
          <div className="kj-moving-request" aria-hidden="true"><Symbol name={stage >= 4 ? 'check' : 'send'} size={15} /></div>
          <div className="kj-actor kj-actor-request" data-active={stage >= 1}><span className="kj-actor-icon"><Symbol name="send" /></span><small>FACULTY / REQUESTER</small><h4>The idea becomes a request.</h4><p>{day} November · {session}</p><span className="kj-node-state">{stage >= 1 ? 'Request submitted' : 'Choose your hall & session'}</span></div>
          <div className="kj-actor kj-actor-approval" data-active={stage >= 2}><span className="kj-actor-icon"><Symbol name="shield" /></span><small>HALL IN-CHARGE</small><h4>A clear approval path.</h4><p>{requirements.join(' · ') || 'Standard room setup'}</p><span className="kj-node-state">{stage >= 2 ? <><Symbol name="check" size={11} /> Approved</> : stage === 1 ? 'Reviewing request…' : 'Waiting for request'}</span></div>
          <div className="kj-actor kj-actor-calendar" data-active={stage >= 4}><span className="kj-actor-icon"><Symbol name="calendar" /></span><small>SHARED HALL SCHEDULE</small><h4>{stage === 5 ? 'Ready for the next moment.' : 'A place on the calendar.'}</h4><div className="kj-calendar-slot"><b>{day}</b><span>Innovation workshop<small>{session} · Main auditorium</small></span></div><span className="kj-node-state">{stage >= 5 ? 'After-event duties complete' : stage >= 4 ? 'Hall ready for your event' : stage >= 2 ? 'Booking confirmed' : 'Session available'}</span></div>
          <div className="kj-actor kj-actor-team" data-active={stage >= 3}><span className="kj-actor-icon"><Symbol name="people" /></span><small>THE HALL TEAM</small><h4>Every person. Their part.</h4><div className="kj-team-tasks">{['Cleaning', 'AV & electrical', 'AC & security'].map((task, i) => <span key={task}><i data-ready={stage >= 4}>{stage >= 4 ? <Symbol name="check" size={10} /> : i + 1}</i>{task}<small>{stage >= 5 ? 'Reset' : stage >= 4 ? 'Ready' : stage >= 3 ? 'Assigned' : 'Waiting'}</small></span>)}</div></div>
        </div><div className="kj-system-narration" key={stage} aria-live="polite"><span><Symbol name={stage >= 4 ? 'check' : 'spark'} size={19} /></span><div><h4>{message[0]}</h4><p>{message[1]}</p></div></div></div>
      </div><StoryControls story={story} label="hall booking walkthrough" />
    </div>
    <Details label="Sessions, approvals and support duties" items={[{ icon: 'calendar', title: 'Sessions that fit your day', body: 'Forenoon, afternoon, full-day and custom sessions, with a shared schedule and hall calendar.' }, { icon: 'shield', title: 'Approvals with a clear owner', body: 'Hall-specific approval chains, request details and a visible status throughout the journey.' }, { icon: 'people', title: 'Ready before. Reset after.', body: 'Team duties, readiness checks, notes, after-event tasks and reports. The full lifecycle, connected.' }]} />
  </div></section>;
}

export function LearningResourcesJourney() {
  const story = useStory(lessonFrameCount, 4200);
  return (
    <section className="kj-section kj-resources" id="learning-resources">
      <div className="k-container">
        <Intro label="Student LMS · Course resources" title="Open the lesson." accent="See what students see.">
          One lesson, four ways in: a PDF field guide, a PowerPoint explanation, a Word worksheet and an animated lesson made in Kalvi’s animation studio. Open any of them.
        </Intro>
        <div className="kj-story-panel" ref={story.ref}>
          <LessonResources step={story.step} playing={story.playing} select={story.select} pause={story.pause} resume={story.resume} replay={story.replay} />
        </div>
      </div>
    </section>
  );
}

export { CodingProfilesJourney } from './CodingMosaic';

const skillRoles = [
  { name: 'Frontend developer', skills: [{ name: 'JavaScript', have: 28, drives: 5 }, { name: 'React', have: 18, drives: 4 }, { name: 'HTML', have: 35, drives: 4 }, { name: 'CSS', have: 30, drives: 3 }] },
  { name: 'Backend developer', skills: [{ name: 'Python', have: 26, drives: 5 }, { name: 'SQL', have: 16, drives: 4 }, { name: 'REST APIs', have: 14, drives: 4 }, { name: 'Data structures', have: 22, drives: 3 }] },
  { name: 'Data analyst', skills: [{ name: 'Python', have: 30, drives: 5 }, { name: 'SQL', have: 18, drives: 5 }, { name: 'Statistics', have: 12, drives: 4 }, { name: 'Data visualisation', have: 15, drives: 3 }] },
];
export function SkillGapJourney() {
  const story = useStory(3, 2400);
  const [role, setRole] = useState(0);
  const current = skillRoles[role]!;
  const gap = [...current.skills].sort((a, b) => a.have - b.have)[0]!;
  return <section className="kj-section kj-skills" id="skill-gap"><div className="k-container">
    <Intro label="SKILL GAP ANALYSIS" title="Which skills does a role need?" accent="See where the cohort stands.">Compare what opportunities need with the skills students bring. See strengths, spot missing skills and give training conversations a clearer starting point.</Intro>
    <div ref={story.ref} className="kj-story-panel"><div className="kj-panel-top"><span><Symbol name="target" /> Where demand meets readiness</span><span className="kj-preview-badge">SAMPLE COHORT · 40 STUDENTS</span></div><div className="kj-role-tabs" aria-label="Explore skill gaps by job role">{skillRoles.map((item, i) => <button type="button" key={item.name} aria-pressed={role === i} onClick={() => { setRole(i); story.replay(); }}>{item.name}</button>)}</div><div className="kj-skills-canvas"><div className="kj-skill-comparison"><div className="kj-comparison-heading"><div><span className="kj-mini-label">SKILLS REQUIRED BY SAMPLE DRIVES</span><h3>{current.name}</h3></div><div className="kj-chart-legend"><span><i />Have the skill</span><span><i />Gap to explore</span></div></div><div className="kj-skill-rows">{current.skills.map((skill, i) => <div className="kj-skill-row" key={`${role}-${skill.name}`}><div><strong>{skill.name}</strong><span>Needed by {skill.drives} sample drives</span><small>{story.step >= 1 ? `${skill.have} of 40 students` : 'Comparing skills…'}</small></div><div className="kj-skill-track"><span style={{ width: story.step >= 1 ? `${skill.have / 40 * 100}%` : '0%', transitionDelay: `${i * 90}ms` }} /><i style={{ width: story.step >= 1 ? `${(40 - skill.have) / 40 * 100}%` : '0%' }} /></div><div className="kj-skill-row-summary"><span>{Math.round(skill.have / 40 * 100)}% with skill</span><span>{40 - skill.have} students without it</span></div></div>)}</div><span className="kj-chart-note">Skill availability in an illustrative cohort; it is not an assessment score.</span></div><aside className="kj-gap-insight" data-ready={story.step >= 2}><span className="kj-insight-symbol"><Symbol name="spark" size={25} /></span><span className="kj-mini-label">A CLEARER NEXT CONVERSATION</span><h3>{story.step >= 2 ? gap.name : 'Connect the dots.'}</h3><strong>{story.step >= 2 ? 40 - gap.have : '—'}<small> students without this skill</small></strong><p>{story.step >= 2 ? `${gap.name} appears in ${gap.drives} sample drives. Use the gap to focus your next learning activity or training discussion.` : 'Bring required skills and student profiles into the same view to see where support can make a difference.'}</p><div><span><Symbol name="check" size={13} /> Student & department views</span><span><Symbol name="check" size={13} /> Job-role skill requirements</span><span><Symbol name="check" size={13} /> Drive readiness comparisons</span></div><a href="#assessments">Explore course assessments</a></aside></div><StoryControls story={story} label="skill gap walkthrough" /></div>
  </div></section>;
}

const answers = ['It stores only a single value.', 'It groups values in an indexed sequence.', 'It can only store text.', 'It removes the need for iteration.'];
export function AssessmentJourney() {
  const story = useStory(4, 2100);
  const [answer, setAnswer] = useState<number | null>(null);
  const [manual, setManual] = useState(false);
  useEffect(() => {
    if (story.playing) { setManual(false); setAnswer(null); }
  }, [story.playing]);
  const chosen = manual ? answer : story.step >= 1 ? 1 : null;
  const correct = chosen === 1;
  const submit = () => { if (chosen !== null) story.select(3); };
  const replay = () => { setManual(false); setAnswer(null); story.replay(); };
  return <section className="kj-section kj-assessments" id="assessments"><div className="k-container">
    <Intro label="COURSE ASSESSMENTS" title="Answer a question." accent="See the feedback.">Build assignments and assessments around your course. Reuse question banks, include programming tasks and bring submissions, grading and feedback back into the learning journey.</Intro>
    <div ref={story.ref} className="kj-story-panel"><div className="kj-panel-top"><span><Symbol name="book" /> Programming foundations / Assessment</span><span className="kj-preview-badge">TRY A SAMPLE QUESTION</span></div><div className="kj-assessment-progress">{['Understand', 'Attempt', 'Submit', 'Review feedback'].map((item, i) => <span key={item} data-active={story.step >= i}><i>{story.step > i ? <Symbol name="check" size={13} /> : <Symbol name={i === 3 ? 'chart' : 'book'} size={13} />}</i>{item}</span>)}</div><div className="kj-assessment-canvas"><div className="kj-question-panel"><div className="kj-question-meta"><span>CONCEPT CHECK · ARRAYS</span><span>1 sample question · 1 point</span></div><h3>What does an array help you do?</h3><p>Choose an answer, then submit to see feedback.</p><div className="kj-answer-options">{answers.map((text, i) => <button type="button" key={text} aria-pressed={chosen === i} disabled={story.step === 3} onClick={() => { setManual(true); setAnswer(i); story.select(1); }} data-result={story.step === 3 && chosen === i ? correct ? 'correct' : 'incorrect' : undefined}><i>{String.fromCharCode(65 + i)}</i><span>{text}</span>{chosen === i && <Symbol name="check" size={16} />}</button>)}</div><div className="kj-assessment-actions"><button type="button" className="kj-action" disabled={chosen === null || story.step === 3} onClick={submit}><Symbol name="check" size={14} />{story.step === 3 ? 'Attempt reviewed' : 'Submit sample answer'}</button><button type="button" onClick={replay}><Symbol name="replay" size={14} />Replay assessment flow</button></div></div><aside className="kj-assessment-feedback" aria-live="polite"><span className="kj-mini-label">YOUR LEARNING, MADE VISIBLE</span><div className="kj-score-ring" style={{ '--score': story.step === 3 ? correct ? '100%' : '0%' : '0%' } as CSSProperties}><div><strong>{story.step === 3 ? correct ? '1 / 1' : '0 / 1' : '—'}</strong><span>{story.step === 3 ? 'sample score' : 'feedback ahead'}</span></div></div><h3>{story.step === 3 ? correct ? 'That’s the idea.' : 'A useful place to learn.' : story.step === 2 ? 'Your work is coming together.' : 'Every attempt tells a story.'}</h3><p>{story.step === 3 ? 'An array groups values in an ordered sequence. An index lets you access a value at a particular position.' : 'A completed attempt brings results and feedback into the student’s course journey.'}</p><div className="kj-assessment-state"><Symbol name={story.step === 3 ? 'check' : 'book'} size={15} />{story.step === 3 ? 'Result & explanation available' : story.step === 2 ? 'Sample submission received' : 'Attempt in progress'}</div><a href="#reports">See how it becomes a report</a></aside></div><StoryControls story={story} label="assessment walkthrough" /></div>
    <Details label="Question banks and marking" items={[{ icon: 'book', title: 'Question banks that grow with you', body: 'Organise reusable multiple-choice and programming questions by course and academic context.' }, { icon: 'code', title: 'Practice and assessment, connected', body: 'Course exercises, assignments and programming tasks bring learning into action.' }, { icon: 'chart', title: 'One view of the learning journey', body: 'Review submissions, grading, feedback and student progress through the course workspace.' }]} />
  </div></section>;
}

const reportViews = [
  { name: 'Learning', title: 'From enrolment to understanding.', icon: 'book' as SymbolName, first: 'Course', total: 'Enrolled', done: 'Completed', rate: 'Completion', rows: [{ name: 'Programming foundations', total: 48, done: 36 }, { name: 'Data structures', total: 42, done: 29 }, { name: 'Database essentials', total: 38, done: 31 }] },
  { name: 'Assessments', title: 'Every attempt, in perspective.', icon: 'check' as SymbolName, first: 'Assessment', total: 'Attempts', done: 'Reviewed', rate: 'Reviewed', rows: [{ name: 'Arrays concept check', total: 48, done: 44 }, { name: 'Programming practice', total: 42, done: 36 }, { name: 'SQL fundamentals', total: 38, done: 32 }] },
  { name: 'Hall booking', title: 'See how your spaces come to life.', icon: 'hall' as SymbolName, first: 'Hall', total: 'Bookings', done: 'Ready', rate: 'Readiness', rows: [{ name: 'Main auditorium', total: 24, done: 22 }, { name: 'Seminar hall', total: 18, done: 16 }, { name: 'Innovation lab', total: 16, done: 14 }] },
  { name: 'Placements', title: 'A clearer view of the season.', icon: 'people' as SymbolName, first: 'Drive', total: 'Registered', done: 'Selected', rate: 'Selection', rows: [{ name: 'Software engineering', total: 48, done: 16 }, { name: 'Graduate developer', total: 42, done: 14 }, { name: 'Data & analytics', total: 38, done: 11 }] },
];
export function ReportsJourney() {
  const story = useStory(3, 1800);
  const [view, setView] = useState(0);
  const [downloaded, setDownloaded] = useState(false);
  const data = reportViews[view]!;
  const total = data.rows.reduce((n, row) => n + row.total, 0);
  const done = data.rows.reduce((n, row) => n + row.done, 0);
  const rate = Math.round(done / total * 100);
  const exportCsv = () => {
    const lines = [[data.first, data.total, data.done, `${data.rate} (%)`], ...data.rows.map(row => [row.name, row.total, row.done, Math.round(row.done / row.total * 100)])];
    const csv = lines.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = `kalvi-${data.name.toLowerCase().replaceAll(' ', '-')}-sample-report.csv`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDownloaded(true);
  };
  return <section className="kj-section kj-reports" id="reports"><div className="k-container">
    <Intro label="REPORTS" title="From a campus summary" accent="to the records behind it.">From courses and assessments to spaces and placements, turn the work happening across campus into clear summaries, detailed reports and conversations that move things forward.</Intro>
    <div ref={story.ref} className="kj-story-panel"><div className="kj-panel-top"><span><Symbol name="chart" /> Your campus, in perspective</span><span className="kj-preview-badge">ILLUSTRATIVE DATA · NOT LIVE ANALYTICS</span></div><div className="kj-report-toolbar"><div className="kj-report-tabs" aria-label="Report category">{reportViews.map((item, i) => <button type="button" key={item.name} aria-pressed={view === i} onClick={() => { setView(i); setDownloaded(false); story.replay(); }}><Symbol name={item.icon} size={15} />{item.name}</button>)}</div><button type="button" className="kj-export" onClick={exportCsv}><Symbol name="download" size={14} />Export sample CSV</button></div><div className="kj-report-content"><div className="kj-report-heading"><span className="kj-mini-label">{data.name.toUpperCase()} REPORT</span><h3>{data.title}</h3><p>Sample records show how the view changes with each part of your campus.</p></div><div className="kj-report-metrics"><div><span>Total {data.total.toLowerCase()}</span><strong>{story.step >= 1 ? total : '—'}</strong><small>Across 3 sample {view === 0 ? 'courses' : view === 1 ? 'assessments' : view === 2 ? 'spaces' : 'drives'}</small></div><div><span>{data.done}</span><strong>{story.step >= 1 ? done : '—'}</strong><small>Visible in the detailed report below</small></div><div><span>{data.rate} rate</span><strong>{story.step >= 1 ? `${rate}%` : '—'}</strong><small>Calculated from these sample records</small></div></div><div className="kj-report-bottom"><div className="kj-report-chart"><div><h4>Make the pattern visible.</h4><span>{data.rate} by {data.first.toLowerCase()}</span></div><div className="kj-report-bars">{data.rows.map((row, i) => <div key={`${view}-${row.name}`}><span>{Math.round(row.done / row.total * 100)}%</span><div><i style={{ height: story.step >= 1 ? `${row.done / row.total * 100}%` : '0%', transitionDelay: `${i * 110}ms` }} /></div><small>{row.name}</small></div>)}</div></div><div className="kj-report-table-wrap"><table><caption>{data.name} · sample report</caption><thead><tr><th scope="col">{data.first}</th><th scope="col">{data.total}</th><th scope="col">{data.done}</th></tr></thead><tbody>{data.rows.map(row => <tr key={row.name}><th scope="row">{row.name}</th><td>{row.total}</td><td><span>{row.done}</span></td></tr>)}</tbody></table><div className="kj-report-ready" aria-live="polite"><Symbol name={story.step >= 2 ? 'check' : 'chart'} size={15} />{downloaded ? 'Sample CSV downloaded.' : story.step >= 2 ? 'The summary and the detail, together.' : 'Bringing the sample view together…'}</div></div></div></div><StoryControls story={story} label="reports walkthrough" /></div>
    <Details label="What each report covers" items={[{ icon: 'book', title: 'Learning, across the course', body: 'Enrolment, activities, grading and student progress support a clearer view of learning.' }, { icon: 'hall', title: 'Spaces, beyond the booking', body: 'Booking records, schedules and hall analytics show how campus spaces are being used.' }, { icon: 'chart', title: 'Outcomes, with context', body: 'Placement, coding and skill-gap reports bring the student journey into the conversation.' }]} />
  </div></section>;
}

export function MoreModulesJourney() {
  return <section className="kt-roadmap" id="coming-next" aria-label="Planned modules">
    <div className="k-container"><details>
      <summary><span><small>Planned modules</small>Leave, campus events and hostel life</span></summary>
      <ul>
        <li><b>Leave &amp; on-duty</b> Requests, approval workflows and balances.</li>
        <li><b>Campus events</b> Registration, attendance, certificates and feedback.</li>
        <li><b>Hostel life</b> Room allotment, outpass requests and the warden workspace.</li>
      </ul>
    </details></div>
  </section>;
}
