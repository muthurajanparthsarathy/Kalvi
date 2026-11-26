'use client';

/**
 * A new exercise — how to make it, before its form (LMS 10-5-2026's Create Exercise launcher): Use a template, Start from
 * scratch, or Describe it in one line. A template or a sentence is looked over — its name and settings — then made at once
 * and opened on its questions (Create & add questions), or taken into the form filled in (Customize). From scratch is the
 * form as it always was. The form saves it, with all its rules (ExerciseForm.tsx); nothing is saved here.
 */
import { useRef, useState } from 'react';
import { Button, Dialog, Field, Input } from '@/components/ui';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';
import { COMMAND_EXAMPLES, TEMPLATES, cardLines, parseCommand, seedOf, summaryOf, type ExerciseSeed, type ParseResult, type SeedType, type TemplateSpec } from '@/lib/exerciseTemplates';
import { contentTabs, courseTypes, WORK_TABS, workOfTab, type Content, type CourseDetail, type Phase } from '@/lib/lms';

type Screen = 'choose' | 'template' | 'command' | 'review';

const METHODS: Array<{ key: 'template' | 'scratch' | 'command'; icon: IconName; title: string; text: string }> = [
  { key: 'template', icon: 'layers', title: 'Use a template', text: 'A ready set-up to look over and create' },
  { key: 'scratch', icon: 'edit', title: 'Start from scratch', text: 'Set every option yourself, step by step' },
  { key: 'command', icon: 'sparkle', title: 'Describe it in one line', text: 'Type it as a sentence, get a draft to look over' },
];
/** A template's badge, in the colours the Add activity window gives the same kinds. */
const LOOK: Record<SeedType | 'blank', { icon: IconName; tone: string }> = {
  MCQ: { icon: 'quiz', tone: 'bg-[#E7F6EC] text-[#1C7A45]' },
  Programming: { icon: 'code', tone: 'bg-[#EEE9FF] text-[#5B3FC4]' },
  Combined: { icon: 'layers', tone: 'bg-[#E6F3FF] text-[#1F6CB0]' },
  Other: { icon: 'edit', tone: 'bg-[#FDEBF6] text-[#A33A84]' },
  blank: { icon: 'plus', tone: 'bg-shell text-ink-2' },
};
const CARD = 'flex min-w-0 flex-col items-start gap-2.5 rounded-10 border border-card bg-white p-3.5 text-left transition-colors hover:border-ink hover:bg-subtle focus-visible:shadow-focus';

export function ExerciseLauncher({
  course,
  phase,
  element,
  content,
  what,
  onProceed,
  onClose,
}: {
  course: CourseDetail['course'];
  phase: Phase;
  /** The tab it's added from — Practice, Practical … */
  element: string;
  /** A mock test's type (MCQ or programming): the other single type isn't offered, as in the form. */
  content?: Content;
  /** What it is when the place says so — certification test, MCQ mock test … */
  what?: string;
  /** No seed: from scratch. `create`: made at once and opened on its questions. */
  onProceed: (seed: ExerciseSeed | undefined, create: boolean) => void;
  onClose: () => void;
}) {
  const youDo = phase === 'YOU_DO';
  // Named as the form names it (ActivityForm `word`): a course's own tab of work gives its name — Practice, Practical.
  const tabs = contentTabs(course);
  const own = element && !WORK_TABS[element] && tabs.includes(element) && workOfTab(courseTypes(course), element, tabs) ? element : '';
  const word = own || (youDo ? 'Assessment' : 'Assignment');
  const noun = what ?? word.toLowerCase();
  // A mock test is MCQ or programming: the other single type is left out (ActivityForm `types`).
  const exclude: SeedType | undefined = content === 'QUIZ' ? 'Programming' : content === 'PROGRAM' ? 'MCQ' : undefined;
  // An assessment is always graded: practice-only templates aren't offered for one.
  const templates = TEMPLATES.filter((t) => (!youDo || t.graded) && t.type !== exclude);

  const [screen, setScreen] = useState<Screen>('choose');
  const [picked, setPicked] = useState<TemplateSpec | null>(null);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [command, setCommand] = useState('');
  const [name, setName] = useState('');
  const [nameErr, setNameErr] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const spec = picked ?? parsed?.spec ?? null;
  const seed = spec ? seedOf(spec, name.trim(), youDo) : null;

  const pick = (t: TemplateSpec) => {
    setPicked(t);
    setParsed(null);
    setName('');
    setNameErr(null);
    setScreen('review');
  };
  const run = (text?: string) => {
    const v = (text ?? command).trim();
    if (!v) return;
    if (text != null) setCommand(text);
    setParsed(parseCommand(v, { youDo, exclude }));
    setPicked(null);
    setName((v.split(',')[0] ?? '').trim().replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60));
    setNameErr(null);
    setScreen('review');
  };
  const create = () => {
    if (!seed) return;
    if (seed.title.length < 2) {
      setNameErr('Give it a name');
      nameRef.current?.focus();
      return;
    }
    onProceed(seed, true);
  };
  const back = (to: Screen) => (
    <Button icon="arrowLeft" onClick={() => setScreen(to)} className="mr-auto">
      {to === 'template' ? 'Change template' : to === 'command' ? 'Edit the sentence' : 'Back'}
    </Button>
  );

  const title =
    screen === 'choose' ? `How do you want to create this ${noun}?` : screen === 'template' ? 'Pick a template' : screen === 'command' ? 'Describe it in one line' : 'Review & create';
  const footer =
    screen === 'choose' ? (
      <Button onClick={onClose}>Cancel</Button>
    ) : screen === 'template' ? (
      <>
        {back('choose')}
        <Button onClick={onClose}>Cancel</Button>
      </>
    ) : screen === 'command' ? (
      <>
        {back('choose')}
        <Button variant="primary" iconRight="chevRight" disabled={!command.trim()} onClick={() => run()}>
          Review
        </Button>
      </>
    ) : (
      <>
        {back(picked ? 'template' : 'command')}
        <Button icon="layers" onClick={() => seed && onProceed(seed, false)}>
          Customize
        </Button>
        <Button variant="primary" icon="check" onClick={create}>
          Create &amp; add questions
        </Button>
      </>
    );

  return (
    <Dialog open onClose={onClose} confirmDiscard={false} width={880} title={title} description={screen === 'review' && picked ? picked.name : undefined} footer={footer}>
      {screen === 'choose' && (
        <div role="group" aria-label="How to create it" className="grid grid-cols-3 gap-3 max-[720px]:grid-cols-1">
          {METHODS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => (m.key === 'scratch' ? onProceed(undefined, false) : setScreen(m.key))}
              className="flex flex-col items-start gap-3 rounded-12 border border-card bg-white p-4 text-left transition-colors hover:border-ink focus-visible:shadow-focus"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-9 bg-accent-wash text-accent">
                <Icon name={m.icon} size={18} />
              </span>
              <span>
                <span className="block text-15 font-semibold text-ink">{m.title}</span>
                <span className="mt-0.5 block text-13 text-ink-3">{m.text}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {screen === 'template' && (
        <div className="grid grid-cols-4 gap-2.5 max-[860px]:grid-cols-3 max-[640px]:grid-cols-2 max-[420px]:grid-cols-1">
          {templates.map((t) => {
            const look = LOOK[t.type];
            const [a, b] = cardLines(seedOf(t, '', youDo));
            return (
              <button key={t.id} type="button" onClick={() => pick(t)} className={CARD}>
                <span className={cx('flex h-9 w-9 items-center justify-center rounded-9', look.tone)}>
                  <Icon name={look.icon} size={17} />
                </span>
                <span className="text-13 font-semibold leading-snug text-ink">{t.name}</span>
                <span className="flex flex-col gap-0.5 text-12 text-ink-3">
                  <span>{a}</span>
                  <span>{b}</span>
                </span>
              </button>
            );
          })}
          {/* LMS's Custom Template: the form with nothing filled in. */}
          <button type="button" onClick={() => onProceed(undefined, false)} className={CARD}>
            <span className={cx('flex h-9 w-9 items-center justify-center rounded-9', LOOK.blank.tone)}>
              <Icon name={LOOK.blank.icon} size={17} />
            </span>
            <span className="text-13 font-semibold leading-snug text-ink">Blank</span>
            <span className="text-12 text-ink-3">Nothing filled in</span>
          </button>
        </div>
      )}

      {screen === 'command' && (
        <div className="flex flex-col gap-3">
          <Input
            aria-label="Describe it in one line"
            autoFocus
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && run()}
            placeholder="e.g. Programming test, 5 questions, 50 marks, 90 minutes, Automation"
            className="h-10"
          />
          <div className="flex flex-wrap gap-1.5">
            {COMMAND_EXAMPLES.map((ex) => (
              <button key={ex} type="button" title={ex} onClick={() => run(ex)} className="rounded-7 border border-control bg-white px-2.5 py-1 text-12 text-ink-2 transition-colors hover:border-ink hover:text-ink">
                {ex.length > 44 ? `${ex.slice(0, 44)}…` : ex}
              </button>
            ))}
          </div>
        </div>
      )}

      {screen === 'review' && seed && (
        <div className="flex flex-col gap-4">
          {parsed && (
            <div className="flex flex-wrap gap-1.5">
              {parsed.detected.map((d) => (
                <span key={d} className="inline-flex h-6 items-center gap-1 rounded-full bg-accent-row px-2.5 text-12 font-medium text-accent-ink">
                  <Icon name="check" size={11} strokeWidth={3} />
                  {d}
                </span>
              ))}
              {parsed.assumed.map((d) => (
                <span key={d} className="inline-flex h-6 items-center rounded-full bg-warn-wash px-2.5 text-12 font-medium text-warn-text">
                  assumed · {d}
                </span>
              ))}
            </div>
          )}
          <Field label={`${word} name`} required error={nameErr}>
            {(id) => (
              <Input
                ref={nameRef}
                id={id}
                autoFocus
                value={name}
                onChange={(e) => (setName(e.target.value), setNameErr(null))}
                onKeyDown={(e) => e.key === 'Enter' && create()}
                placeholder={youDo ? 'Unit I test — arrays and sorting' : 'Exercise 3 — loops'}
                invalid={!!nameErr}
                className="max-w-[460px]"
              />
            )}
          </Field>
          <dl className="flex flex-col rounded-10 border border-line-soft">
            {summaryOf(seed, youDo).map(([k, v]) => (
              <div key={k} className="flex items-baseline justify-between gap-4 border-b border-line-soft px-3.5 py-2 text-13 last:border-b-0">
                <dt className="text-ink-3">{k}</dt>
                <dd className="text-right font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </Dialog>
  );
}
