'use client';

/**
 * Coding filters on a drive's All candidates, behind its Advanced filters button: a row made of the same parts as
 * the one above it. Sites come first, because the rest count on the sites picked: then Problem type, Difficulty, Problems
 * solved, Contest rating and Active days. Every list and count comes from `people`, so only what these students have
 * actually solved is offered.
 *
 * Nothing reaches the list while a panel is open: ticks and numbers stay a draft, the panel's button says how many
 * students they'd leave (on a drive, how many would be Ready), and pressing it applies them. Closing any other way drops them.
 */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { FilterField, FilterFoot, FilterFootButton, FilterOption, FilterSearch, MultiSelect, Popover } from '@/components/ui';
import { CODING_COLUMNS, CODING_META, CODING_PLATFORMS, codingValue, metricLabel, type CodingPlatform } from '@/lib/coding';
import {
  codingParts,
  hasSite,
  LEVEL_ONLY_ON,
  LEVEL_ORDER,
  LEVEL_SITES,
  levelReadings,
  niceRound,
  passesCoding,
  ratingReadings,
  RATING_SITES,
  solvedReadings,
  spread,
  TOPIC_GROUPS,
  TOPIC_HINT,
  TOPIC_SITES,
  topicGroup,
  topicMatches,
  topicReadings,
  type CodingFilterValue,
  type CodingPerson,
  type Minimum,
} from '@/lib/codingFilter';
import { cx, fmt } from '@/lib/format';
import type { IconName } from '@/lib/icons';
import styles from './workspace.module.css';

const students = (n: number) => `${fmt.int(n)} ${n === 1 ? 'student' : 'students'}`;
const qualify = (n: number) => `${fmt.int(n)} ${n === 1 ? 'student qualifies' : 'students qualify'}`;
const siteNames = (list: CodingPlatform[], word: string) => {
  const names = list.map((p) => CODING_META[p].name);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
};
/** A panel's width, narrower on a small screen. */
const fit = (width: number) => (typeof window === 'undefined' ? width : Math.min(width, window.innerWidth - 32));
/** Headings inside a list, as in the other filters. */
const HEADING = 'flex h-7 items-center justify-between gap-2 px-2 text-115 font-medium text-group';
const LIST = 'max-h-[340px] min-h-0 flex-1 overflow-y-auto p-1';
const SOURCE = 'From the students’ public profiles, read once a day. A student passes if any one site meets the number; numbers from different sites are never added together.';

/** What a panel's button says. On a drive the filters take nobody off the list: they say who is Ready. */
const DoneText = createContext((n: number) => `Show ${students(n)}`);
const readyText = (n: number) => `Apply · ${students(n)} ready`;

/** `matches`: how many students would be left with these filters. */
type Shared = { people: CodingPerson[]; sites: CodingPlatform[]; matches: (patch: Partial<CodingFilterValue>) => number };

/** A panel's ticks and numbers before they're applied. */
function useDraft<T>(value: T, onChange: (v: T) => void) {
  const [draft, setDraft] = useState<{ v: T } | null>(null);
  return {
    cur: draft ? draft.v : value,
    put: (v: T) => setDraft({ v }),
    /** Opening a panel starts from what's applied, so anything left from a panel closed without applying is gone. */
    reset: () => setDraft(null),
    apply: () => {
      if (draft) onChange(draft.v);
      setDraft(null);
    },
  };
}

/** A filter field with its own panel. `picks` is what it's set to, first one shown. */
function Field({ label, icon, allLabel, picks, width, onOpen, children }: { label: string; icon: IconName; allLabel: string; picks: string[]; width: number; onOpen: () => void; children: (close: () => void) => ReactNode }) {
  return (
    <Popover
      label={label}
      width={fit(width)}
      trigger={({ open, toggle, ref }) => (
        <FilterField
          buttonRef={ref}
          open={open}
          active={picks.length > 0}
          icon={icon}
          text={picks[0] ?? allLabel}
          more={picks.length - 1}
          label={`${label}: ${picks.length ? picks.join(', ') : allLabel}`}
          title={picks.length > 1 ? picks.join(' · ') : undefined}
          onClick={() => {
            if (!open) onOpen();
            toggle();
          }}
          className={styles.filterGrow}
        />
      )}
    >
      {children}
    </Popover>
  );
}

function Foot({ how, left, canClear, onClear, onShow }: { how?: string; left: number; canClear: boolean; onClear: () => void; onShow: () => void }) {
  const doneText = useContext(DoneText);
  return (
    <>
      {how && (
        <details className="shrink-0 border-t border-line px-2.5 py-1.5 text-12 text-ink-3">
          <summary className="cursor-pointer">How these numbers are counted</summary>
          <p className="mt-1 leading-[1.5]">{how}</p>
        </details>
      )}
      <FilterFoot done={doneText(left)} onDone={onShow}>
        <FilterFootButton disabled={!canClear} onClick={onClear}>Clear</FilterFootButton>
      </FilterFoot>
    </>
  );
}

/** A number box that can be empty while typing; only whole numbers from `min` up reach `onChange`. */
function NumberBox({ id, value, min, onChange, onEnter, autoFocus, marker }: { id: string; value: number | null; min: number; onChange: (v: number | null) => void; onEnter: () => void; autoFocus?: boolean; marker?: boolean }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => setText(value == null ? '' : String(value)), [value]);
  return (
    <input
      id={id}
      type="number"
      inputMode="numeric"
      min={min}
      value={text}
      // eslint-disable-next-line jsx-a11y/no-autofocus -- ticking a row is asking to set its number
      autoFocus={autoFocus}
      data-autofocus={marker || undefined}
      data-dirty-ignore
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        // Up and down change the number here; in the panel they'd move between rows.
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.stopPropagation();
        if (e.key === 'Enter') onEnter();
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setText(raw);
        const v = parseInt(raw, 10);
        if (raw === '') onChange(null);
        else if (!Number.isNaN(v) && v >= min) onChange(v);
      }}
      onBlur={() => setText(value == null ? '' : String(value))}
      className="num h-8 w-[76px] rounded-7 border border-control bg-white px-2 text-13 font-semibold text-ink outline-none transition-[border-color,box-shadow] focus:border-accent focus:shadow-focus-soft"
    />
  );
}

function Result({ main, highest }: { main: string; highest?: number }) {
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-125">
      <b className="font-semibold text-accent-ink">{main}</b>
      {highest !== undefined && <span className="text-ink-3">Highest is {fmt.int(highest)}</span>}
    </p>
  );
}

/** One level or problem type: ticking it opens its minimum. */
function Row({ id, name, hint, count, picked, values, focus, prompt = 'Minimum problems solved', onToggle, onMin, onEnter }: { id: string; name: string; hint?: string; count: number; picked?: Minimum; values: number[]; focus: boolean; prompt?: string; onToggle: () => void; onMin: (v: number) => void; onEnter: () => void }) {
  return (
    <div className={picked ? 'rounded-7 bg-accent-row' : undefined}>
      <FilterOption role="checkbox" on={!!picked} label={name} hint={hint} count={fmt.int(count)} onClick={onToggle} />
      {picked && (
        <div className="flex flex-col gap-1.5 pb-2.5 pl-[34px] pr-2">
          <div className="flex flex-wrap items-center gap-2 text-13 text-ink">
            <label htmlFor={id}>{prompt}</label>
            <NumberBox id={id} value={picked.min} min={1} autoFocus={focus} onChange={(v) => v != null && onMin(v)} onEnter={onEnter} />
          </div>
          <Result main={qualify(values.filter((v) => v >= picked.min).length)} highest={Math.max(0, ...values)} />
        </div>
      )}
    </div>
  );
}

/** Ticks and minimums for one list (problem types or levels). */
function useMinimums(value: Minimum[], onChange: (v: Minimum[]) => void, order?: (a: string, b: string) => number) {
  const [fresh, setFresh] = useState<string | null>(null);
  return {
    fresh,
    pickedOf: (name: string) => value.find((x) => x.name === name),
    toggle: (name: string, suggested: number) => {
      if (value.some((x) => x.name === name)) return onChange(value.filter((x) => x.name !== name));
      setFresh(name);
      const next = [...value, { name, min: Math.max(1, suggested) }];
      onChange(order ? next.sort((a, b) => order(a.name, b.name)) : next);
    },
    setMin: (name: string, min: number) => onChange(value.map((x) => (x.name === name ? { ...x, min } : x))),
  };
}

function ProblemType({ people, sites, matches, value, onChange }: Shared & { value: Minimum[]; onChange: (v: Minimum[]) => void }) {
  const [q, setQ] = useState('');
  const draft = useDraft(value, onChange);
  const pick = useMinimums(draft.cur, draft.put);
  const all = useMemo(() => {
    const names = new Set<string>();
    for (const x of people) for (const p of sites) for (const t of Object.keys(x.codingDetail?.[p]?.topics ?? {})) names.add(t);
    return [...names]
      .map((name) => {
        const values = people.map((x) => topicReadings(x, name, sites)[0]?.value ?? 0).filter((v) => v > 0);
        return { name, values, mid: spread(values).mid };
      })
      .sort((a, b) => b.values.length - a.values.length || a.name.localeCompare(b.name));
  }, [people, sites]);
  const needle = q.trim().toLowerCase();
  const list = needle ? all.filter((t) => topicMatches(t.name, needle)) : all;
  const covered = sites.filter((p) => TOPIC_SITES.includes(p));
  const rest = sites.filter((p) => !TOPIC_SITES.includes(p));
  const how = [SOURCE, covered.length ? `Problem types are counted from ${siteNames(covered, 'and')}.` : 'Tick LeetCode or Codeforces under Sites.', rest.length ? `${siteNames(rest, 'and')} don’t share problem types.` : '', 'One problem can have several types, so the counts overlap.', 'A student must meet every type you tick.'].filter(Boolean).join(' ');
  return (
    <Field
      label="Problem type"
      icon="tag"
      allLabel="All problem types"
      picks={value.map((t) => `${t.name} ${fmt.int(t.min)}+`)}
      width={330}
      onOpen={() => {
        setQ('');
        draft.reset();
      }}
    >
      {(close) => {
        const show = () => (draft.apply(), close());
        return (
          <>
            <FilterSearch value={q} onChange={setQ} label="Problem types" placeholder="Search — Array, hash map, DP…" />
            <div className={LIST}>
              <div className={HEADING}><span>Tick a type, then set the minimum</span><span>Students</span></div>
              {TOPIC_GROUPS.map((g) => {
                const items = list.filter((t) => topicGroup(t.name) === g);
                if (!items.length) return null;
                return (
                  <div key={g} role="group" aria-label={g} className="pb-1">
                    <div className={HEADING}>{g}</div>
                    {items.map((t) => (
                      <Row key={t.name} id={`cf-type-${t.name.replace(/\W/g, '')}`} name={t.name} hint={TOPIC_HINT[t.name]} count={t.values.length} picked={pick.pickedOf(t.name)} values={t.values} focus={pick.fresh === t.name} onToggle={() => pick.toggle(t.name, niceRound(t.mid))} onMin={(v) => pick.setMin(t.name, v)} onEnter={show} />
                    ))}
                  </div>
                );
              })}
              {!list.length && <p className="px-2.5 py-6 text-center text-12 text-ink-4">{needle ? 'No matches' : covered.length ? 'None of these students has problem types yet' : 'Only LeetCode and Codeforces share problem types'}</p>}
            </div>
            <Foot how={how} left={matches({ topics: draft.cur })} canClear={draft.cur.length > 0} onClear={() => draft.put([])} onShow={show} />
          </>
        );
      }}
    </Field>
  );
}

const levelRank = (a: string, b: string) => LEVEL_ORDER.indexOf(a) - LEVEL_ORDER.indexOf(b);

function Difficulty({ people, sites, matches, value, onChange }: Shared & { value: Minimum[]; onChange: (v: Minimum[]) => void }) {
  const draft = useDraft(value, onChange);
  const pick = useMinimums(draft.cur, draft.put, levelRank);
  const covered = sites.filter((p) => LEVEL_SITES.includes(p));
  const rows = useMemo(
    () =>
      LEVEL_ORDER.map((name) => {
        const values = people.map((x) => levelReadings(x, name, sites)[0]?.value ?? 0).filter((v) => v > 0);
        return { name, values, mid: spread(values).mid };
      }).filter((l) => l.values.length > 0),
    [people, sites],
  );
  const how = [SOURCE, covered.length ? `Levels are counted from ${siteNames(covered, 'and')}.` : 'Tick LeetCode, Codeforces or GeeksforGeeks under Sites.', covered.includes('codeforces') ? 'Codeforces rates problems instead of naming a level: Easy is below 1200, Medium 1200–1799, Hard 1800 and up.' : '', 'Difficulty and problem type are separate filters — the sites don’t say how many Array problems were Medium.', 'A student must meet every level you tick.'].filter(Boolean).join(' ');
  return (
    <Field label="Difficulty" icon="chart" allLabel="All difficulties" picks={value.map((l) => `${l.name} ${fmt.int(l.min)}+`)} width={330} onOpen={draft.reset}>
      {(close) => {
        const show = () => (draft.apply(), close());
        return (
          <>
            <div className={LIST}>
              <div className={HEADING}><span>Tick a level, then set the minimum</span><span>Students</span></div>
              {rows.map((l) => {
                const only = LEVEL_ONLY_ON[l.name];
                return <Row key={l.name} id={`cf-level-${l.name.replace(/\W/g, '')}`} name={l.name} hint={only && covered.length > 1 ? `${CODING_META[only].name} only` : undefined} count={l.values.length} picked={pick.pickedOf(l.name)} values={l.values} focus={pick.fresh === l.name} onToggle={() => pick.toggle(l.name, niceRound(l.mid))} onMin={(v) => pick.setMin(l.name, v)} onEnter={show} />;
              })}
              {!rows.length && <p className="px-2.5 py-6 text-center text-12 text-ink-4">None of these students has levels yet</p>}
            </div>
            <Foot how={how} left={matches({ levels: draft.cur })} canClear={draft.cur.length > 0} onClear={() => draft.put([])} onShow={show} />
          </>
        );
      }}
    </Field>
  );
}

const scoreColumn = (p: CodingPlatform) => CODING_COLUMNS.find((c) => c.key === p)!;

/** Each platform's own score, in its own unit: tick a platform, then set its minimum. A student must meet every one ticked. */
function PlatformScore({ people, sites, matches, value, onChange }: Shared & { value: Minimum[]; onChange: (v: Minimum[]) => void }) {
  const draft = useDraft(value, onChange);
  const pick = useMinimums(draft.cur, draft.put);
  const rows = useMemo(
    () =>
      sites
        .map((p) => {
          const values = people.map((x) => codingValue(x.coding, p)).filter((v): v is number => v != null && v > 0);
          return { p, metric: metricLabel(p, scoreColumn(p).metric!), values, mid: spread(values).mid };
        })
        .filter((r) => r.values.length > 0),
    [people, sites],
  );
  return (
    <Field label="Platform score" icon="sparkle" allLabel="All platform scores" picks={value.map((s) => `${scoreColumn(s.name as CodingPlatform).label} ${fmt.int(s.min)}+`)} width={330} onOpen={draft.reset}>
      {(close) => {
        const show = () => (draft.apply(), close());
        return (
          <>
            <div className={LIST}>
              <div className={HEADING}><span>Tick a platform, then set the minimum</span><span>Students</span></div>
              {rows.map((r) => (
                <Row key={r.p} id={`cf-score-${r.p}`} name={CODING_META[r.p].name} hint={r.metric} count={r.values.length} picked={pick.pickedOf(r.p)} values={r.values} focus={pick.fresh === r.p} prompt={`Minimum ${r.metric.toLowerCase()}`} onToggle={() => pick.toggle(r.p, niceRound(r.mid))} onMin={(v) => pick.setMin(r.p, v)} onEnter={show} />
              ))}
              {!rows.length && <p className="px-2.5 py-6 text-center text-12 text-ink-4">None of these students has a score yet</p>}
            </div>
            <Foot how={`${SOURCE} Here each platform keeps its own number, and a student must meet every platform you tick.`} left={matches({ scores: draft.cur })} canClear={draft.cur.length > 0} onClear={() => draft.put([])} onShow={show} />
          </>
        );
      }}
    </Field>
  );
}

/** Problems solved, Contest rating and Active days: one number each, with quick choices. */
function NumberFilter({ id, label, icon, allLabel, desc, prompt, after, picked, value, onChange, read, people, left }: { id: string; label: string; icon: IconName; allLabel: string; desc: string; prompt: string; after?: string; picked: string; value: number | null; onChange: (v: number | null) => void; read: (x: CodingPerson) => number | null; people: CodingPerson[]; left: (v: number | null) => number }) {
  const draft = useDraft(value, onChange);
  const cur = draft.cur;
  const values = useMemo(() => people.map(read).filter((v): v is number => v != null), [people, read]);
  const sp = spread(values);
  const choices = [...new Set([sp.mid, sp.high, sp.top].map(niceRound).filter((v) => v > 0))];
  const atLeast = (min: number) => values.filter((v) => v >= min).length;
  return (
    <Field label={label} icon={icon} allLabel={allLabel} picks={value == null ? [] : [picked]} width={320} onOpen={draft.reset}>
      {(close) => {
        const show = () => (draft.apply(), close());
        return (
          <>
            <div className="flex shrink-0 flex-col gap-2 px-2.5 py-2.5">
              <p className="text-12 leading-[1.45] text-ink-3">{desc}</p>
              <div className="flex flex-wrap items-center gap-2 text-13 text-ink">
                <label htmlFor={id}>{prompt}</label>
                <NumberBox id={id} value={cur} min={0} marker onChange={draft.put} onEnter={show} />
                {after && <span className="text-ink-2">{after}</span>}
              </div>
              <Result main={!values.length ? 'None of these students has this yet' : cur != null ? qualify(atLeast(cur)) : `${students(values.length)} ${values.length === 1 ? 'has' : 'have'} this`} highest={values.length ? sp.max : undefined} />
            </div>
            {choices.length > 0 && (
              <div className={`${LIST} border-t border-line`}>
                <div className={HEADING}><span>Quick choices</span><span>Students</span></div>
                {choices.map((v) => (
                  <FilterOption key={v} role="checkbox" on={cur === v} label={`${fmt.int(v)} or more`} count={fmt.int(atLeast(v))} onClick={() => draft.put(cur === v ? null : v)} />
                ))}
              </div>
            )}
            <Foot left={left(cur)} canClear={cur != null} onClear={() => draft.put(null)} onShow={show} />
          </>
        );
      }}
    </Field>
  );
}

/** `platformPage`: the page is about the platforms, so Sites says so and each platform's own score can be filtered. `className` joins the row's own classes. */
export function CodingFilters({ people, value, onChange, platformPage, className }: { people: CodingPerson[]; value: CodingFilterValue; onChange: (v: CodingFilterValue) => void; platformPage?: boolean; className?: string }) {
  const allSites = useMemo(() => CODING_PLATFORMS.filter((p) => people.some((x) => hasSite(x, p))), [people]);
  const sites = value.sites ?? allSites;
  const set = (patch: Partial<CodingFilterValue>) => onChange({ ...value, ...patch });
  const matches = (patch: Partial<CodingFilterValue>) => {
    const next = { ...value, ...patch };
    const parts = codingParts(next);
    return people.filter((x) => passesCoding(x, next, parts)).length;
  };
  const readSolved = useMemo(() => (x: CodingPerson) => solvedReadings(x, sites)[0]?.value ?? null, [sites]);
  const readRating = useMemo(() => (x: CodingPerson) => ratingReadings(x, sites)[0]?.value ?? null, [sites]);
  const readActive = useMemo(() => (x: CodingPerson) => x.coding?.activeDays30 ?? null, []);
  const sitesField = (
    <MultiSelect
      icon="globe"
      label={platformPage ? 'Coding platform' : 'Sites'}
      allLabel={platformPage ? 'All coding platforms' : 'All sites'}
      options={allSites.map((p) => ({ value: p, label: CODING_META[p].name, count: people.filter((x) => hasSite(x, p)).length }))}
      value={value.sites ?? []}
      onChange={(v) => set({ sites: v.length ? (v as CodingPlatform[]) : null })}
      searchable={false}
      className={styles.filterGrow}
    />
  );
  const row = (
    <div className={cx(styles.filterRow, className)} role="group" aria-label="Coding filters">
      {sitesField}
      {platformPage && <PlatformScore people={people} sites={sites} matches={matches} value={value.scores} onChange={(scores) => set({ scores })} />}
      <ProblemType people={people} sites={sites} matches={matches} value={value.topics} onChange={(topics) => set({ topics })} />
      <Difficulty people={people} sites={sites} matches={matches} value={value.levels} onChange={(levels) => set({ levels })} />
      <NumberFilter people={people} id="cf-solved" label="Problems solved" icon="check" allLabel="Any problems solved" desc="All problems a student has solved on one site." prompt="Minimum problems solved" picked={`Solved ${fmt.int(value.solved ?? 0)}+`} value={value.solved} onChange={(solved) => set({ solved })} read={readSolved} left={(solved) => matches({ solved })} />
      <NumberFilter people={people} id="cf-rating" label="Contest rating" icon="sparkle" allLabel="Any contest rating" desc={`${siteNames(RATING_SITES, 'or')} rating. Students with no rated contest aren’t counted.`} prompt="Minimum rating" picked={`Rating ${fmt.int(value.rating ?? 0)}+`} value={value.rating} onChange={(rating) => set({ rating })} read={readRating} left={(rating) => matches({ rating })} />
      <NumberFilter people={people} id="cf-active" label="Active days" icon="clock" allLabel="Any active days" desc="Days with a solved problem or submission on any site." prompt="Minimum active days" after="of the last 30" picked={`Active ${fmt.int(value.active ?? 0)}+ days`} value={value.active} onChange={(active) => set({ active })} read={readActive} left={(active) => matches({ active })} />
    </div>
  );
  return platformPage ? row : <DoneText.Provider value={readyText}>{row}</DoneText.Provider>;
}
