'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, CreatedStamp, Field, Input, SkeletonLines, useConfirm, useToast } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { useTerm } from '@/lib/session';
import { COURSE_KINDS, kindLabel, type Course, type Structure } from '@/lib/structure';

type Dept = Structure['departments'][number];

/**
 * A semester's courses, one department at a time (a batch can run several). Each department keeps one list per
 * semester — every batch of that department uses it.
 */
export function SemesterCourses({ departments, semester, canEditOf }: { departments: Dept[]; semester: number; /** Add / remove this department's courses. */ canEditOf: (d: Dept) => boolean }) {
  const t = useTerm();
  const [deptId, setDeptId] = useState(departments[0]?.id ?? '');
  const dept = departments.find((d) => d.id === deptId) ?? departments[0];
  const course = t('label.course', { lower: true });
  const courses = t('label.course', { plural: true, lower: true });

  if (!dept)
    return (
      <p className="text-12 text-ink-3">
        No {t('label.department', { lower: true })} runs this {t('label.batch', { lower: true })} yet — link one in Academic structure to add its {courses}.
      </p>
    );
  return (
    <div className="flex flex-col gap-3">
      {/* Always shown — even a batch run by one department names it. */}
      {departments.length > 0 && (
        <div className="flex flex-wrap gap-[3px] self-start rounded-9 bg-shell p-[3px]" role="tablist" aria-label={t('label.department', { plural: true })}>
          {departments.map((d) => (
            <button
              key={d.id}
              type="button"
              role="tab"
              aria-selected={d.id === dept.id}
              title={d.name}
              onClick={() => setDeptId(d.id)}
              className={cx(
                'h-7 rounded-7 border px-3 text-125 transition-all',
                d.id === dept.id ? 'border-card bg-white font-medium text-ink shadow-[0_1px_2px_rgba(23,24,27,.08)]' : 'border-transparent text-ink-3 hover:bg-white/60 hover:text-ink',
              )}
            >
              {d.code}
            </button>
          ))}
        </div>
      )}
      <DeptCourses key={dept.id} dept={dept} semester={semester} canEdit={canEditOf(dept)} single={departments.length === 1} course={course} courses={courses} />
    </div>
  );
}

function DeptCourses({ dept, semester, canEdit, single, course, courses }: { dept: Dept; semester: number; canEdit: boolean; single: boolean; course: string; courses: string }) {
  const t = useTerm();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const key = ['structure', 'courses', dept.id, semester];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<{ items: Course[] }>('/structure/courses', { departmentId: dept.id, semester }) });
  // Nothing chosen for you: name, code, credits and type are all filled in by the user.
  const blank = { name: '', code: '', kind: '', credits: '' };
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState(blank);
  const [err, setErr] = useState<Record<string, string>>({});
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ['structure', 'courses', dept.id, 'all'] });
    void qc.invalidateQueries({ queryKey: ['structure'], exact: true });
  };
  const add = useMutation({
    mutationFn: () => api.post('/structure/courses', { departmentId: dept.id, semesterNumber: semester, ...v, credits: Number(v.credits) }),
    onSuccess: () => {
      toast({ message: `${v.name} added to ${dept.code} ${t('label.semester', { lower: true })} ${semester}` });
      setV(blank);
      setErr({});
      refresh();
    },
    onError: (e: Error) => {
      if (e instanceof ApiError && Object.keys(e.fieldErrors).length) setErr(e.fieldErrors);
      else toast({ message: e.message, tone: 'error' });
    },
  });
  const del = useMutation({
    mutationFn: (c: Course) => api.del(`/structure/courses/${c.id}`),
    onSuccess: (_r, c) => {
      toast({ message: `${c.name} removed` });
      refresh();
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const items = q.data?.items ?? [];
  const credits = items.reduce((a, c) => a + c.credits, 0);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-12 text-ink-3">
        {single ? `${dept.code} · ` : ''}
        {dept.name}’s {t('label.semester', { lower: true })} {semester} list — every {dept.code} {t('label.batch', { lower: true })} uses it.
      </p>
      {!q.data ? (
        <SkeletonLines rows={4} />
      ) : items.length === 0 ? (
        <div className="flex flex-col items-start gap-1 rounded-10 border border-dashed border-control-hover px-4 py-3.5">
          <span className="text-13 font-medium text-ink">No {courses} yet</span>
          <span className="text-12 text-ink-3">
            Add the {courses} {dept.code} students study in this {t('label.semester', { lower: true })}.
          </span>
        </div>
      ) : (
        <div className="overflow-hidden rounded-10 border border-hairline bg-white">
          <table className="w-full table-fixed text-13">
            <thead>
              <tr className="h-[34px] bg-subtle text-left text-115 text-group">
                <th className="px-3.5 font-medium">{t('label.course')}</th>
                <th className="w-[92px] px-3 font-medium">Code</th>
                <th className="w-[104px] px-3 font-medium">Type</th>
                <th className="w-[64px] px-3 text-right font-medium">Credits</th>
                {canEdit && <th className="w-[40px]" />}
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id} className="group border-t border-line-soft transition-colors hover:bg-hover">
                  <td className="max-w-0 truncate px-3.5 py-2 font-medium text-ink" title={c.name}>
                    {c.name}
                  </td>
                  <td className="num truncate px-3 py-2 text-ink-3">{c.code}</td>
                  <td className="truncate px-3 py-2 text-ink-3">{kindLabel(c.kind)}</td>
                  <td className="num px-3 py-2 text-right text-ink-2">{c.credits}</td>
                  {canEdit && (
                    <td className="pr-1.5 text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Remove ${c.name}`}
                        loading={del.isPending && del.variables?.id === c.id}
                        onClick={async () => (await confirm({ title: `Remove ${c.name}?`, body: 'It comes off this semester’s course list.', action: 'Remove' })) && del.mutate(c)}
                        className="opacity-40 group-hover:opacity-100"
                      >
                        <Icon name="trash" size={14} />
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line bg-subtle">
                <td className="px-3.5 py-2 text-12 text-ink-3" colSpan={3}>
                  {items.length} {items.length === 1 ? course : courses} · total credits
                </td>
                <td className="num px-3 py-2 text-right font-semibold text-ink">{credits}</td>
                {canEdit && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {canEdit &&
        (adding ? (
          <form
            className="flex animate-up flex-col gap-3 rounded-10 border border-line bg-subtle p-4"
            onSubmit={(e) => {
              e.preventDefault();
              add.mutate();
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <h4 className="text-135 font-semibold text-ink">
                Add a {course} to {dept.code} · {t('label.semester', { lower: true })} {semester}
              </h4>
              <CreatedStamp live />
            </div>
            <Field label={`${t('label.course')} name`} required error={err.name}>
              {(id) => <Input id={id} data-autofocus value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Data Structures" />}
            </Field>
            <div className="grid grid-cols-[1fr_110px] gap-3">
              <Field label={`${t('label.course')} code`} required error={err.code}>
                {(id) => <Input id={id} value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase().replace(/\s/g, '') })} placeholder="CS302" />}
              </Field>
              <Field label="Credits" required error={err.credits}>
                {(id) => <Input id={id} inputMode="numeric" value={v.credits} onChange={(e) => setV({ ...v, credits: e.target.value.replace(/[^0-9]/g, '').slice(0, 2) })} />}
              </Field>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-125 font-medium text-[#2B2D31]">
                {t('label.course')} type <span className="text-danger">*</span>
              </span>
              <div className="flex flex-wrap gap-[3px] self-start rounded-9 bg-shell p-[3px]" role="radiogroup" aria-label={`${t('label.course')} type`}>
                {COURSE_KINDS.map((k) => (
                  <button
                    key={k.value}
                    type="button"
                    role="radio"
                    aria-checked={v.kind === k.value}
                    onClick={() => setV({ ...v, kind: k.value })}
                    className={cx(
                      'h-7 rounded-7 border px-3 text-125 transition-all',
                      v.kind === k.value ? 'border-card bg-white font-medium text-ink shadow-[0_1px_2px_rgba(23,24,27,.08)]' : 'border-transparent text-ink-3 hover:bg-white/60 hover:text-ink',
                    )}
                  >
                    {k.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                onClick={() => {
                  setAdding(false);
                  setV(blank);
                  setErr({});
                }}
              >
                Done
              </Button>
              <Button type="submit" variant="primary" icon="plus" loading={add.isPending} disabled={v.name.trim().length < 2 || v.code.length < 3 || !v.kind || v.credits === ''}>
                Add {course}
              </Button>
            </div>
          </form>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="group inline-flex h-8 items-center gap-1.5 rounded-8 border border-dashed border-control-hover bg-white px-3 text-13 font-medium text-ink-2 transition-colors hover:border-ink-4 hover:text-ink"
            >
              <Icon name="plus" size={13} className="transition-transform duration-300 group-hover:rotate-90" />
              Add {course}
            </button>
          </div>
        ))}
    </div>
  );
}
