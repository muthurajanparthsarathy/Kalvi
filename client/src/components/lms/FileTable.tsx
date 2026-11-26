'use client';

import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { Button, Input, Pager, SearchInput, Select, Status } from '@/components/ui';
import { cx, fmt } from '@/lib/format';
import { fileSize, useResources, type Resource } from '@/lib/lms';
import { typeOf } from './ResourceWorkspace';

const PAGE = 10;

/** A file's badge in the list (LearningTree.tsx looksOf). */
export type FileLook = { badge: ReactNode; tone: string };

type FileStatus = 'Visible' | 'Hidden' | 'Done' | 'Opened' | 'Not opened';
/** Where a file stands, in words (the Status filter): staff — shown to students or hidden; a student — their own. */
function statusOf(r: Resource, staff: boolean): FileStatus {
  if (staff) return r.visible ? 'Visible' : 'Hidden';
  if (r.mine?.doneAt) return 'Done';
  if (r.mine?.openedAt) return 'Opened';
  return 'Not opened';
}
const TONE = { Visible: 'ok', Hidden: 'neutral', Done: 'ok', Opened: 'progress', 'Not opened': 'neutral' } as const;

/** LMS 10-5-2026's orders for a student's resources. Recommended: the course's own order. */
const SORTS = { recommended: 'Recommended order', recent: 'Recently added', oldest: 'Oldest first', az: 'A–Z' } as const;
type Sort = keyof typeof SORTS;
/** Added on, as LMS offers it (Today, Last 7 days, a range of days). */
const ADDED = { any: 'Any time', today: 'Today', week: 'Last 7 days', range: 'Custom range' } as const;
type Added = keyof typeof ADDED;

const DAY = 86_400_000;
const today = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
/** A date field's value (yyyy-mm-dd) → the start of that day, in the viewer's time. */
const dayOf = (v: string) => {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1).getTime();
};
function addedIn(r: Resource, added: Added, from: string, to: string) {
  if (added === 'any') return true;
  const t = new Date(r.createdAt).getTime();
  if (added === 'today') return t >= today();
  if (added === 'week') return t >= today() - 6 * DAY;
  return (!from || t >= dayOf(from)) && (!to || t < dayOf(to) + DAY);
}
const stop = (e: MouseEvent) => e.stopPropagation();

/**
 * A lesson tab's files of one kind (PDF, PPT, Word, Video …) in its List view — the table LMS 10-5-2026 shows a student
 * their resources (I Do → Lecture: LectureResourceList), in Kalvi's look: # · Name · Type · Added on · Size, then
 * Status (and staff's Students) and Open; a click anywhere on a row opens it. Over it, out in the open — no Filter menu:
 * search, Type (when there's more than one), Added on, Sort, Status, Folder (when there are folders).
 */
export function FileTable({
  items,
  courseId,
  staff,
  look,
  onOpen,
  onWatch,
  menu,
}: {
  items: Resource[];
  courseId: string;
  staff: boolean;
  look: (r: Resource) => FileLook;
  onOpen: (r: Resource) => void;
  /** Staff: who has opened and finished it (ProgressDrawer). */
  onWatch: (r: Resource) => void;
  /** Staff in Edit mode: the file's ⋯ menu. */
  menu?: (r: Resource) => ReactNode;
}) {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [added, setAdded] = useState<Added>('any');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<Sort>('recommended');
  const [status, setStatus] = useState('');
  const [folder, setFolder] = useState('');
  const [page, setPage] = useState(1);
  // How many students the course expects (staff's "3/40 opened"): the course's resource list, already loaded, has it.
  const expected = useResources(courseId).data?.expected ?? null;

  const types = useMemo(() => [...new Set(items.map(typeOf))].sort(), [items]);
  const statuses = useMemo(() => [...new Set(items.map((r) => statusOf(r, staff)))], [items, staff]);
  const folders = useMemo(() => [...new Set(items.map((r) => r.folder).filter((f): f is string => !!f))].sort((a, b) => a.localeCompare(b)), [items]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const out = items.filter(
      (r) =>
        (!t || [r.title, r.fileName, r.description].some((x) => (x ?? '').toLowerCase().includes(t))) &&
        (!type || typeOf(r) === type) &&
        addedIn(r, added, from, to) &&
        (!status || statusOf(r, staff) === status) &&
        (!folder || r.folder === folder),
    );
    if (sort === 'recent') out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    else if (sort === 'oldest') out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    else if (sort === 'az') out.sort((a, b) => a.title.localeCompare(b.title));
    return out;
  }, [items, q, type, added, from, to, status, folder, sort, staff]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages);
  const shown = rows.slice((at - 1) * PAGE, at * PAGE);
  const filtering = !!(q || type || added !== 'any' || status || folder);
  const clear = () => (setQ(''), setType(''), setAdded('any'), setFrom(''), setTo(''), setStatus(''), setFolder(''), setPage(1));
  // Whatever changes what shows goes back to its first page.
  const pick = (set: (v: string) => void) => (e: { target: { value: string } }) => (set(e.target.value), setPage(1));

  const th = 'h-9 px-3 text-left text-11 font-semibold uppercase tracking-[.05em] text-ink-4 whitespace-nowrap';
  const td = 'h-12 px-3 align-middle text-13 text-ink-2';

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput label="Search resources" placeholder="Search resources" value={q} onChange={(v) => (setQ(v), setPage(1))} className="h-9 min-w-[200px] flex-1 max-[640px]:basis-full" />
        {types.length > 1 && (
          <Select aria-label="Type" value={type} onChange={pick(setType)} className="w-[130px] shrink-0">
            <option value="">All types</option>
            {types.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        )}
        <Select aria-label="Added on" value={added} onChange={pick((v) => setAdded(v as Added))} className="w-[150px] shrink-0">
          {(Object.keys(ADDED) as Added[]).map((k) => (
            <option key={k} value={k}>
              {ADDED[k]}
            </option>
          ))}
        </Select>
        {added === 'range' && (
          <>
            <Input aria-label="Added from" type="date" value={from} max={to || undefined} onChange={pick(setFrom)} className="h-9! w-[150px]!" />
            <Input aria-label="Added to" type="date" value={to} min={from || undefined} onChange={pick(setTo)} className="h-9! w-[150px]!" />
          </>
        )}
        <Select aria-label="Sort" value={sort} onChange={pick((v) => setSort(v as Sort))} className="w-[190px] shrink-0">
          {(Object.keys(SORTS) as Sort[]).map((k) => (
            <option key={k} value={k}>
              {SORTS[k]}
            </option>
          ))}
        </Select>
        <Select aria-label="Status" value={status} onChange={pick(setStatus)} className="w-[150px] shrink-0">
          <option value="">All status</option>
          {statuses.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        {folders.length > 0 && (
          <Select aria-label="Folder" value={folder} onChange={pick(setFolder)} className="w-[170px] shrink-0">
            <option value="">All folders</option>
            {folders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        )}
        {filtering && (
          <Button size="sm" variant="ghost" onClick={clear}>
            Clear
          </Button>
        )}
      </div>

      {/* Each column after Name has its share of the width, so they sit evenly spaced; Name has the rest, a long one cut
          short. Narrow (the outline beside it, a tablet): Added on goes first, then Size, before it scrolls sideways. */}
      <div className="@container overflow-x-auto rounded-10 border border-card bg-white">
        <table className="w-full min-w-[520px] border-collapse">
          <thead className="border-b border-card bg-shell">
            <tr>
              <th className={cx(th, 'w-12 pl-4')}>#</th>
              <th className={th}>Name</th>
              <th className={cx(th, 'w-[8%]')}>Type</th>
              <th className={cx(th, 'w-[16%] @max-[820px]:hidden')}>Added on</th>
              <th className={cx(th, 'w-[8%] @max-[680px]:hidden')}>Size</th>
              <th className={cx(th, 'w-[12%]')}>Status</th>
              {staff && <th className={cx(th, 'w-[13%]')}>Students</th>}
              <th className={cx(th, 'w-[9%] pr-4 text-right')}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => {
              const l = look(r);
              const s = statusOf(r, staff);
              return (
                <tr key={r.id} onClick={() => onOpen(r)} className="cursor-pointer border-b border-card last:border-b-0 hover:bg-shell">
                  <td className={cx(td, 'num pl-4 text-ink-4')}>{(at - 1) * PAGE + i + 1}</td>
                  <td className={cx(td, 'max-w-0')}>
                    <span title={r.title} className="flex min-w-0 items-center gap-2.5">
                      <span className={cx('flex h-8 w-8 shrink-0 items-center justify-center rounded-8 text-[10px] font-bold', l.tone)}>{l.badge}</span>
                      <span className="truncate font-medium text-ink">{r.title}</span>
                    </span>
                  </td>
                  <td className={td}>
                    <span className="whitespace-nowrap rounded-6 border border-card px-1.5 py-0.5 text-11 font-semibold tracking-[.03em] text-ink-2">{typeOf(r)}</span>
                  </td>
                  <td className={cx(td, 'num whitespace-nowrap @max-[820px]:hidden')}>
                    {fmt.date(r.createdAt)}, {fmt.time12(r.createdAt)}
                  </td>
                  <td className={cx(td, 'num whitespace-nowrap @max-[680px]:hidden')}>{r.kind === 'FILE' && r.fileSize ? fileSize(r.fileSize) : '—'}</td>
                  <td className={td}>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <Status tone={TONE[s]}>{s}</Status>
                      {staff && r.kind === 'FILE' && !r.download && <span className="whitespace-nowrap text-12 text-ink-4">View only</span>}
                    </span>
                  </td>
                  {staff && (
                    <td className={td} onClick={stop}>
                      {r.seen ? (
                        <button type="button" onClick={() => onWatch(r)} title="Who has opened and finished it" className="num whitespace-nowrap rounded-6 px-1 text-12 text-ink-3 hover:bg-white hover:text-ink">
                          {r.seen.opened}
                          {expected != null ? `/${expected}` : ''} opened · {r.seen.done} done
                        </button>
                      ) : (
                        <span className="text-ink-4">—</span>
                      )}
                    </td>
                  )}
                  {/* Its own clicks stay here: Open opens it once, the ⋯ menu doesn't open it at all. */}
                  <td className={cx(td, 'pr-4')} onClick={stop}>
                    <div className="flex items-center justify-end gap-1">
                      <Button size="sm" onClick={() => onOpen(r)}>
                        Open
                      </Button>
                      {menu?.(r)}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!shown.length && (
              <tr>
                <td colSpan={staff ? 8 : 7} className="h-24 text-center text-13 text-ink-3">
                  <span className="inline-flex flex-col items-center gap-2">
                    Nothing matches
                    {filtering && (
                      <Button size="sm" onClick={clear}>
                        Clear filters
                      </Button>
                    )}
                  </span>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {pages > 1 && <Pager page={at} pageCount={pages} total={rows.length} shown={shown.length} from={(at - 1) * PAGE + 1} onPage={setPage} />}
      </div>
    </div>
  );
}
