'use client';

/**
 * Skill gap → Skills by job role: what each job role needs, set once — a drive with the role starts with these
 * skills (its "Skills needed" can then be changed). A role with nothing set shows a suggested set to start from;
 * nothing is filled in until it's saved. Skill names come from Settings → Dynamic fields → Skills (new ones join it).
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, ComboSelect, SearchInput, useToast } from '@/components/ui';
import { ToolbarSelect } from '@/components/placement/ListControls';
import { api } from '@/lib/api';
import { cx, fmt } from '@/lib/format';
import { Icon } from '@/lib/icons';
import type { Analysis } from './SkillGap';
import styles from './skills.module.css';

/** A starting point for common job roles (only offered — never saved unless picked). */
const SUGGEST: Record<string, string[]> = {
  'software engineer': ['Java', 'Python', 'Data structures & algorithms', 'OOP', 'SQL', 'Git'],
  'associate software engineer': ['Java', 'Data structures & algorithms', 'OOP', 'SQL', 'Aptitude'],
  'full stack developer': ['JavaScript', 'React', 'Node.js', 'SQL', 'REST APIs', 'Git'],
  'frontend developer': ['HTML', 'CSS', 'JavaScript', 'TypeScript', 'React', 'Git'],
  'backend developer': ['Java', 'Spring Boot', 'SQL', 'REST APIs', 'Git'],
  developer: ['JavaScript', 'SQL', 'Git', 'Problem solving'],
  'data analyst': ['SQL', 'Excel', 'Python', 'Power BI', 'Data analysis'],
  'data scientist': ['Python', 'Machine learning', 'SQL', 'Data analysis'],
  'devops engineer': ['Linux', 'Docker', 'Kubernetes', 'AWS', 'Git'],
  'qa / test engineer': ['Testing', 'Selenium', 'SQL', 'Java'],
  'network engineer': ['Networking', 'Linux', 'Cyber security'],
  'system engineer': ['Linux', 'Networking', 'Python', 'Problem solving'],
  'technical support engineer': ['Networking', 'Linux', 'Communication', 'Problem solving'],
  'graduate engineer trainee': ['Aptitude', 'Communication', 'Problem solving'],
  'design engineer': ['AutoCAD', 'SolidWorks', 'ANSYS'],
  'production engineer': ['AutoCAD', 'Problem solving', 'Teamwork'],
  'business analyst': ['Excel', 'SQL', 'Power BI', 'Communication'],
  'management trainee': ['Communication', 'Excel', 'Presentation', 'Teamwork'],
  'hr executive': ['Communication', 'Excel', 'Presentation'],
  'sales & marketing executive': ['Communication', 'Presentation', 'Teamwork'],
  intern: ['Communication', 'Problem solving', 'Teamwork'],
  'member technical staff': ['Data structures & algorithms', 'Java', 'C++', 'SQL', 'Problem solving'],
  'systems engineer': ['Java', 'Python', 'SQL', 'Aptitude', 'Communication'],
  'assistant system engineer': ['Java', 'SQL', 'Aptitude', 'Communication'],
  'programmer analyst trainee': ['Java', 'SQL', 'OOP', 'Aptitude', 'Communication'],
  'project engineer': ['Java', 'SQL', 'Aptitude', 'Communication'],
  analyst: ['SQL', 'Excel', 'Aptitude', 'Communication'],
};

export function RoleSkills({ data }: { data: Analysis }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'all' | 'set' | 'unset'>('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: (v: { role: string; skills: string[] }) => api.put('/placement/skills/roles', v),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: ['placement', 'skills'] });
      void qc.invalidateQueries({ queryKey: ['fields'] });
      toast({ message: v.skills.length ? `${v.role}: ${v.skills.length} skill${v.skills.length === 1 ? '' : 's'} saved` : `${v.role}: skills cleared` });
      setEditing(null);
    },
    onError: (e: Error) => toast({ message: e.message, tone: 'error' }),
  });
  const vocab = data.vocabulary.map((v) => v.label);
  const needle = find.trim().toLowerCase();
  const rows = data.roles.filter((r) => (!needle || r.role.toLowerCase().includes(needle)) && (show === 'all' || (show === 'set' ? r.skills.length > 0 : !r.skills.length)));
  const setCount = data.roles.filter((r) => r.skills.length).length;
  const start = (role: string, skills: string[]) => (setEditing(role), setDraft(skills));
  const dirty = (role: string) => editing === role && JSON.stringify(draft) !== JSON.stringify(data.roles.find((r) => r.role === role)?.skills.map((s) => s.label) ?? []);

  return (
    <section className={styles.card} aria-label="Skills by job role">
      <div className={styles.cardHead}>
        <span className={styles.cardTitle}>
          <b>Skills by job role</b>
          <span>
            Set what each job role needs once — drives with the role start with these skills, and each drive can change its own. {fmt.int(setCount)} of {fmt.int(data.roles.length)} roles set.
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <SearchInput value={find} onChange={setFind} label="Find a job role" placeholder="Find a job role" className={styles.search} />
          <ToolbarSelect icon="filter" label="Show" value={show} onChange={(v) => setShow(v as typeof show)} active={show !== 'all'} className={styles.filterWide}>
            <option value="all">All job roles</option>
            <option value="unset">Skills not set</option>
            <option value="set">Skills set</option>
          </ToolbarSelect>
        </span>
      </div>
      {!data.canEdit && (
        <p className="border-b border-line px-[18px] py-2.5 text-12 text-ink-3">
          <Icon name="lock" size={12} className="mr-1 inline" />
          Only people who can edit drives can change these.
        </p>
      )}
      {rows.length ? (
        rows.map((r) => {
          const on = editing === r.role;
          const suggestion = (SUGGEST[r.role.toLowerCase()] ?? []).filter((s) => !r.skills.some((x) => x.label.toLowerCase() === s.toLowerCase()));
          return (
            <div key={r.role} className={styles.roleRow}>
              <span className={styles.roleName}>
                <b>{r.role}</b>
                <span>{r.drives ? `Used by ${r.drives} drive${r.drives === 1 ? '' : 's'}` : 'Not used by a drive yet'}</span>
              </span>
              {on ? (
                <div className={styles.editor}>
                  <ComboSelect multiple noun="skill" options={vocab} value={draft} onChange={setDraft} placeholder="Pick the skills this role needs" />
                  {!draft.length && suggestion.length > 0 && (
                    <span className={styles.suggest}>
                      Suggested: {suggestion.join(', ')}
                      <button type="button" className="font-medium text-link hover:underline" onClick={() => setDraft(suggestion)}>
                        Use these
                      </button>
                    </span>
                  )}
                  <span className="flex items-center gap-2">
                    <Button size="sm" variant="primary" icon="check" loading={save.isPending} disabled={!dirty(r.role)} onClick={() => save.mutate({ role: r.role, skills: draft })}>
                      Save
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                    <span className="text-12 text-ink-4">New names join Settings → Dynamic fields → Skills.</span>
                  </span>
                </div>
              ) : r.skills.length ? (
                <span className={styles.chips}>
                  {r.skills.map((s) => (
                    <span key={s.key} className={styles.chip}>
                      {s.label}
                    </span>
                  ))}
                </span>
              ) : (
                <span className={styles.suggest}>
                  <span className="text-warn-text">No skills yet</span>
                  {suggestion.length > 0 && data.canEdit && (
                    <>
                      <span className="text-ink-4">·</span>
                      <span>Suggested: {suggestion.join(', ')}</span>
                      <button type="button" className="font-medium text-link hover:underline disabled:text-ink-4" disabled={!!editing} onClick={() => start(r.role, suggestion)}>
                        Use these
                      </button>
                    </>
                  )}
                </span>
              )}
              {data.canEdit && !on && (
                <Button
                  size="sm"
                  icon="edit"
                  disabled={!!editing}
                  onClick={() =>
                    start(
                      r.role,
                      r.skills.map((s) => s.label),
                    )
                  }
                  className={cx(!!editing && 'opacity-50')}
                >
                  {r.skills.length ? 'Change' : 'Set skills'}
                </Button>
              )}
            </div>
          );
        })
      ) : (
        <div className={styles.note}>
          <b>No job roles match</b>
          <p>Job roles come from Settings → Dynamic fields → Job roles and the drives.</p>
        </div>
      )}
    </section>
  );
}
