'use client';

/**
 * We Do / You Do exercises — the pieces their lists use (the Resources workspace's We Do / You Do tabs): an exercise's
 * status changes and its ⋯ menu (edit questions, settings, publish / activate / deactivate / close, remove), and its
 * settings in the exercise form (ExerciseForm.tsx). Its questions are added on its own page.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { Button, MenuItem, Popover, useConfirm, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { Icon } from '@/lib/icons';
import { type ActivityDetail, type ActivityItem, type ActivityStatus, type CourseDetail } from '@/lib/lms';
import { ActivityForm } from './ExerciseForm';

/** Publish / activate / deactivate / close / reopen an exercise — `done` is the toast. */
export function useActivityStatus(id: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (v: { status: ActivityStatus; done: string }) => api.post(`/lms/activities/${id}/status`, { status: v.status }),
    onSuccess: (_r, v) => {
      toast({ message: v.done });
      void qc.invalidateQueries({ queryKey: ['lms'] });
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
}

/**
 * The ⋯ on an exercise — on its row and on its own page: edit its questions, its settings, what its status allows next
 * (Publish a draft · Deactivate / Close an active one · Activate an inactive one · Reopen a closed one · back to draft
 * while nobody has handed in) and Remove.
 */
export function ActivityMenu({
  a,
  can,
  handedIn,
  editHref,
  onManage,
  onSettings,
  onRemoved,
}: {
  a: { id: string; title: string; status: ActivityStatus };
  can: { editActivities: boolean; deleteActivities: boolean };
  /** Known on the list: offers "Back to draft" when it's 0. */
  handedIn?: number;
  editHref?: string;
  /** Opens its questions here instead of on its own page (the course page does this). */
  onManage?: () => void;
  onSettings?: () => void;
  onRemoved?: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const router = useRouter();
  const status = useActivityStatus(a.id);
  const del = useMutation({
    mutationFn: () => api.del(`/lms/activities/${a.id}`),
    onSuccess: () => {
      toast({ message: 'Removed' });
      void qc.invalidateQueries({ queryKey: ['lms'] });
      onRemoved?.();
    },
    onError: (e) => toast({ message: (e as Error).message, tone: 'error' }),
  });
  const set = (s: ActivityStatus, done: string) => status.mutate({ status: s, done });
  if (!can.editActivities && !can.deleteActivities) return null;
  return (
    <Popover
      role="menu"
      label={`More for ${a.title}`}
      align="right"
      width={270}
      trigger={({ toggle, ref }) => (
        <Button ref={ref} size="icon" variant="ghost" aria-label={`More for ${a.title}`} loading={status.isPending || del.isPending} onClick={toggle}>
          <Icon name="dots" size={14} />
        </Button>
      )}
    >
      {(close) => (
        <div className="flex flex-col p-1">
          {(onManage || editHref) && (
            <MenuItem icon="edit" hint="add, search, order" onClick={() => (close(), onManage ? onManage() : router.push(editHref!))}>
              Manage questions
            </MenuItem>
          )}
          {can.editActivities && (
            <>
              {onSettings && (
                <MenuItem icon="calendar" hint="dates, tries" onClick={() => (close(), onSettings())}>
                  Edit settings
                </MenuItem>
              )}
              {a.status === 'DRAFT' && (
                <MenuItem icon="check" onClick={() => (close(), set('PUBLISHED', 'Published — students see it (its questions from the start time)'))}>
                  Publish
                </MenuItem>
              )}
              {a.status === 'INACTIVE' && (
                <MenuItem icon="check" onClick={() => (close(), set('PUBLISHED', 'Activated — students see it again'))}>
                  Activate
                </MenuItem>
              )}
              {a.status === 'CLOSED' && (
                <MenuItem icon="check" onClick={() => (close(), set('PUBLISHED', 'Reopened — answers are taken again'))}>
                  Reopen
                </MenuItem>
              )}
              {(a.status === 'PUBLISHED' || a.status === 'CLOSED') && (
                <MenuItem icon="eye" hint="hide it" onClick={() => (close(), set('INACTIVE', 'Deactivated — students don’t see it; their work is kept'))}>
                  Deactivate
                </MenuItem>
              )}
              {a.status === 'PUBLISHED' && (
                <MenuItem icon="lock" hint="no more answers" onClick={() => (close(), set('CLOSED', 'Closed — no more answers'))}>
                  Close
                </MenuItem>
              )}
              {a.status !== 'DRAFT' && handedIn === 0 && (
                <MenuItem icon="history" onClick={() => (close(), set('DRAFT', 'Back to draft'))}>
                  Back to draft
                </MenuItem>
              )}
            </>
          )}
          {can.deleteActivities && (
            <MenuItem
              icon="trash"
              danger
              onClick={async () => {
                close();
                if (await confirm({ title: `Remove “${a.title}”?`, body: 'Its questions and everything students handed in go too.', action: 'Remove' })) del.mutate();
              }}
            >
              Remove
            </MenuItem>
          )}
        </div>
      )}
    </Popover>
  );
}

/** Settings from the list: loads the exercise, then the form. */
export function SettingsFor({ id, detail, onClose }: { id: string; detail: CourseDetail; onClose: () => void }) {
  const q = useQuery({ queryKey: ['lms', 'activity', id], queryFn: () => api.get<ActivityDetail>(`/lms/activities/${id}`) });
  const a = q.data?.activity;
  return a && q.data ? <ActivityForm detail={detail} phase={a.phase} activity={a} questions={q.data.questions} onClose={onClose} /> : null;
}
