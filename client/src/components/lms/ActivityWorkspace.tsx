'use client';

/**
 * One exercise opened inside the course page — the syllabus and the tabs around it stay where they are, and only this
 * panel changes. It has all its own page has (ActivityPage — which sends staff here): what the exercise is, its questions
 * (Manage questions) or who handed in (Submissions), its Settings, Publish / Activate, and its ⋯. Back returns to the
 * list it came from.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, ErrorState, Notice, SkeletonLines } from '@/components/ui';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { activityState, type ActivityDetail, type CourseDetail } from '@/lib/lms';
import { ActivityMenu, useActivityStatus } from './Activities';
import { Head, Roster } from './ActivityPage';
import { ActivityForm } from './ExerciseForm';
import { ManageQuestions } from './ManageQuestions';

export function ActivityWorkspace({ id, backLabel = 'Back', onBack }: { id: string; backLabel?: string; onBack: () => void }) {
  const q = useQuery({ queryKey: ['lms', 'activity', id], queryFn: () => api.get<ActivityDetail>(`/lms/activities/${id}`) });
  const d = q.data;
  const courseId = d?.activity.courseId;
  // Its settings need the course (its outline, tabs and types) — the page around it has it loaded already.
  const course = useQuery({ queryKey: ['lms', 'course', courseId], queryFn: () => api.get<CourseDetail>(`/lms/courses/${courseId}`), enabled: !!courseId });
  const status = useActivityStatus(id);
  const [view, setView] = useState<'questions' | 'submissions'>('questions');
  const [settings, setSettings] = useState(false);

  if (q.isError) return <ErrorState message={(q.error as Error).message} onRetry={() => void q.refetch()} />;
  if (!d) return <SkeletonLines rows={8} />;

  const a = d.activity;
  const state = activityState(a);
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" icon="arrowLeft" onClick={onBack}>
          {backLabel}
        </Button>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {d.can.seeSubmissions && (
            <Button size="sm" icon={view === 'submissions' ? 'quiz' : 'person'} onClick={() => setView(view === 'submissions' ? 'questions' : 'submissions')}>
              {view === 'submissions' ? 'Questions' : 'Submissions'}
            </Button>
          )}
          {d.can.editActivities && (
            <>
              <Button size="sm" icon="calendar" onClick={() => setSettings(true)}>
                Settings
              </Button>
              {a.status === 'DRAFT' && (
                <Button size="sm" variant="primary" loading={status.isPending} onClick={() => status.mutate({ status: 'PUBLISHED', done: 'Published — students see it (its questions from the start time)' })}>
                  Publish
                </Button>
              )}
              {a.status === 'INACTIVE' && (
                <Button size="sm" variant="primary" loading={status.isPending} onClick={() => status.mutate({ status: 'PUBLISHED', done: 'Activated — students see it again' })}>
                  Activate
                </Button>
              )}
            </>
          )}
          <ActivityMenu a={a} can={d.can} onRemoved={onBack} />
        </span>
      </div>

      <Head d={d} as="h2" />

      {a.status === 'DRAFT' && <Notice tone="info">A draft — students don’t see it yet. Add its questions, then Publish{d.role === null ? '' : ' (its students are told)'}.</Notice>}
      {a.status === 'INACTIVE' && <Notice tone="info">Inactive — students don’t see it; what they handed in is kept. Activate it to show it again.</Notice>}
      {state === 'SCHEDULED' && <Notice tone="info">Scheduled — students see it listed now, and its questions from {fmt.dayTime(a.opensAt)}.</Notice>}
      {state === 'CLOSED' && a.status === 'PUBLISHED' && <Notice tone="info">Ended {fmt.dayTime(a.dueAt)} — late answers aren’t taken. Change the end time in Settings to open it again.</Notice>}

      {view === 'questions' ? <ManageQuestions d={d} onEditExercise={d.can.editActivities ? () => setSettings(true) : undefined} /> : <Roster activityId={a.id} />}
      {settings && course.data && <ActivityForm detail={course.data} phase={a.phase} activity={a} questions={d.questions} onClose={() => setSettings(false)} />}
    </div>
  );
}
