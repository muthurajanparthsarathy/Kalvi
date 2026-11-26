'use client';

/**
 * A course's Curriculum page: the college's syllabus steps, filled in for this course. The course form only decides
 * that a course follows the curriculum; everything the syllabus asks for is set here, where there is room for it and
 * for saying what each step is for.
 *
 * The steps, what each is called and how many units or outcomes it asks for are the college's (LMS → Settings →
 * Curriculum). This page asks for exactly those, in that order — so a college that teaches a different way gets a
 * different page without anything here being changed. Each step says what it is for before it asks for anything.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Button, Notice, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { EMPTY_SYLLABUS, useLmsMe, useLmsOptions, type CourseDetail, type Syllabus } from '@/lib/lms';
import { stepSummary, STEP_HELP, SyllabusStep } from './Syllabus';

export function CourseCurriculum({ detail }: { detail: CourseDetail }) {
  const { course, can } = detail;
  const qc = useQueryClient();
  const toast = useToast();
  const me = useLmsMe();
  const opts = useLmsOptions();
  const curriculum = opts.data?.curriculum;
  const steps = useMemo(() => (curriculum?.steps ?? []).filter((x) => x.on), [curriculum]);

  const saved = JSON.stringify(course.syllabus ?? EMPTY_SYLLABUS);
  const [v, setV] = useState<Syllabus>(() => JSON.parse(saved) as Syllabus);
  // A save comes back tidied: the page starts again from it.
  useEffect(() => setV(JSON.parse(saved) as Syllabus), [saved]);
  const dirty = JSON.stringify(v) !== saved;
  // Which step is open. The first one to start with, so the page opens on something rather than a wall of headings.
  const [open, setOpen] = useState<string | null>(null);
  const openKey = open ?? steps[0]?.key ?? null;

  const save = useMutation({
    mutationFn: () => api.put(`/lms/courses/${course.id}`, { ...bodyOf(course), syllabus: v }),
    onSuccess: () => {
      toast({ message: 'Syllabus saved' });
      void qc.invalidateQueries({ queryKey: ['lms', 'course', course.id] });
    },
    onError: (e) => toast({ message: e instanceof ApiError ? e.message : (e as Error).message, tone: 'error' }),
  });

  const edit = can.outline;
  const done = (key: string) => {
    const step = steps.find((x) => x.key === key);
    if (!step) return false;
    const s = stepSummary(step, v);
    return !(s.startsWith('0 ') || s === 'Not mapped yet' || s === '0–0–0–0' || s === '' || s === '0 text books · 0 references');
  };

  if (!course.followsCurriculum)
    return (
      <Notice tone="info">
        This course doesn’t follow the college’s curriculum. Pick <b className="font-medium">Curriculum</b> in its details → Course hierarchy to set it up this way.
      </Notice>
    );

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-wrap items-start justify-between gap-3 rounded-12 border border-card bg-white p-4">
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-14 font-semibold text-ink">The college’s curriculum, filled in for {course.code}</span>
          <span className="max-w-[640px] text-13 text-ink-3">
            Every course on the curriculum is set up through the same steps, so the college’s syllabus reads the same way whoever writes it. The steps below are the college’s — what they are called, what order they
            come in, and how many units or outcomes they ask for are all set in LMS → Settings.
          </span>
        </span>
        <span className="flex items-center gap-2">
          {me.data?.editSettings && (
            <Link href="/lms/settings#lms-curriculum" className="text-13 font-medium text-link hover:underline">
              Change the steps →
            </Link>
          )}
          {edit && (
            <Button variant="primary" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
              Save
            </Button>
          )}
        </span>
      </section>

      {!steps.length ? (
        <Notice tone="info">The college’s curriculum has no steps switched on yet — there is nothing to fill in.</Notice>
      ) : (
        <>
          {/* Where you are: every step, how far it has got, and a jump to it. */}
          <nav aria-label="The steps" className="flex flex-wrap gap-1.5">
            {steps.map((step, i) => (
              <button
                key={step.key}
                type="button"
                aria-current={openKey === step.key || undefined}
                onClick={() => setOpen(step.key)}
                className={cx(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-12 font-medium',
                  openKey === step.key ? 'border-ink bg-ink text-white' : done(step.key) ? 'border-[#B6E0C6] bg-[#ECF8F0] text-[#1C7A45] hover:border-[#1C7A45]' : 'border-control text-ink-2 hover:border-control-hover',
                )}
              >
                <span className={cx('num', openKey === step.key ? 'text-white/70' : 'text-ink-4')}>{i + 1}</span>
                {step.label}
                {done(step.key) && openKey !== step.key && <Icon name="check" size={11} strokeWidth={3} />}
              </button>
            ))}
          </nav>

          {steps.map((step, i) => {
            const on = openKey === step.key;
            return (
              <section key={step.key} className={cx('rounded-12 border bg-white', on ? 'border-ink' : 'border-card')}>
                <button type="button" aria-expanded={on} onClick={() => setOpen(on ? '' : step.key)} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                  <span className={cx('num flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-12 font-semibold', done(step.key) ? 'bg-[#ECF8F0] text-[#1C7A45]' : 'bg-shell text-ink-2')}>{i + 1}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-14 font-semibold text-ink">{step.label}</span>
                    <span className="truncate text-12 text-ink-3">{stepSummary(step, v)}</span>
                  </span>
                  <Icon name="chevDown" size={14} className={cx('shrink-0 text-ink-3 transition-transform', on && 'rotate-180')} />
                </button>
                {on && (
                  <div className="flex flex-col gap-4 border-t border-line-soft px-4 py-4">
                    {/* What this step is for, before it asks for anything. */}
                    <p className="max-w-[760px] rounded-10 bg-subtle px-3 py-2.5 text-12 text-ink-2">{STEP_HELP[step.kind]}</p>
                    <fieldset disabled={!edit} className="flex flex-col gap-4">
                      <SyllabusStep step={step} c={curriculum!} v={v} onChange={setV} />
                    </fieldset>
                    <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                      {i > 0 && (
                        <Button size="sm" onClick={() => setOpen(steps[i - 1]!.key)}>
                          Back to {steps[i - 1]!.label}
                        </Button>
                      )}
                      {i < steps.length - 1 && (
                        <Button size="sm" onClick={() => setOpen(steps[i + 1]!.key)}>
                          Next: {steps[i + 1]!.label}
                        </Button>
                      )}
                      {edit && (
                        <Button size="sm" variant="primary" className="ml-auto" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>
                          Save
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            );
          })}
          {dirty && edit && <Notice tone="warn">Not saved yet — Save keeps what you have filled in.</Notice>}
        </>
      )}
    </div>
  );
}

/**
 * A course's details as the save needs them back. The course endpoint takes the whole course, so what isn't being
 * changed here is sent back as it was — only the syllabus moves.
 */
function bodyOf(c: CourseDetail['course']) {
  return {
    code: c.code,
    title: c.title,
    description: c.description,
    subjectId: c.subjectId || null,
    subjectName: c.subjectName || null,
    degreeId: c.degreeId || null,
    departmentId: c.departmentId || null,
    degreeName: c.degreeName || null,
    departmentName: c.departmentName || null,
    batchId: c.batchId || null,
    sectionId: c.sectionId || null,
    semester: c.semester,
    level: c.level,
    startsOn: c.startsOn,
    endsOn: c.endsOn,
    layout: c.layout,
    tabs: c.tabs,
    levelNames: c.levelNames,
    pedagogy: c.pedagogy,
    resourceTypes: c.resourceTypes,
    languages: c.languages,
    followsCurriculum: c.followsCurriculum,
  };
}
