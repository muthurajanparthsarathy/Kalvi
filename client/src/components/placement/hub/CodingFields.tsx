'use client';

/**
 * Registration step 4 → Coding profiles: the student's usernames on LeetCode, Codeforces, CodeChef, HackerRank,
 * Codewars and GeeksforGeeks. Each username is checked against the site as they type ("Found · 412 solved" / "No profile named …");
 * a saved username shows what the last refresh found. Only public usernames — never passwords.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { api } from '@/lib/api';
import { cx } from '@/lib/format';
import { Icon } from '@/lib/icons';
import { CODING_META, CODING_PLATFORMS, handleFromInput, headline, type CodingPlatform, type CodingPlatformView, type CodingView, type HandleCheck } from '@/lib/coding';
import type { Profile } from '@/lib/placementHub';
import { HANDLE_RE, MY_CODING_KEY, PlatformMark } from '../coding/parts';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

type Tone = 'ok' | 'danger' | 'warn' | 'muted';
const TONE: Record<Tone, string> = { ok: 'text-ok', danger: 'text-danger', warn: 'text-warn-ink', muted: 'text-ink-3' };

export function CodingUsernames({ v, set, err, disabled }: { v: Profile; set: (fn: (p: Profile) => void) => void; err: (path: string) => string | undefined; disabled: boolean }) {
  const saved = useQuery({ queryKey: MY_CODING_KEY, queryFn: () => api.get<CodingView>('/placement/me/coding'), retry: false, staleTime: 30_000 });
  const byPlatform = new Map((saved.data?.platforms ?? []).map((p) => [p.platform, p]));
  const coding = v.certifications.coding;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-13 text-ink-3">
        Your username on each site you practise on. We read your public profile — never your password — and your placement team checks that each one is yours. Add the ones you use; all are optional.
      </p>
      <div className="flex flex-col rounded-10 border border-line">
        {CODING_PLATFORMS.map((k) => (
          <UsernameRow
            key={k}
            platform={k}
            value={coding?.[k] ?? ''}
            onChange={(t) => set((d) => void (d.certifications.coding = { ...d.certifications.coding, [k]: t }))}
            error={err(`certifications.coding.${k}`)}
            disabled={disabled}
            saved={byPlatform.get(k)}
          />
        ))}
      </div>
      <p className="flex items-start gap-2 text-125 text-ink-3">
        <Icon name="info" size={14} className="mt-0.5" />
        Staff see solved counts, ratings and activity from these sites on your registration. They refresh every day, so your numbers update as you practise.
      </p>
    </div>
  );
}

function UsernameRow({ platform, value, onChange, error, disabled, saved }: { platform: CodingPlatform; value: string; onChange: (v: string) => void; error?: string; disabled: boolean; saved?: CodingPlatformView }) {
  const id = useId();
  const meta = CODING_META[platform];
  const handle = value.trim();
  const debounced = useDebounced(handle, 700);
  const valid = HANDLE_RE.test(handle);
  const savedSame = !!saved && saved.handle.toLowerCase() === handle.toLowerCase();
  const trustSaved = savedSame && (saved!.status === 'OK' || saved!.status === 'NOT_FOUND');
  const live = useQuery({
    queryKey: ['placement', 'coding', 'check', platform, debounced.toLowerCase()],
    queryFn: () => api.post<HandleCheck>('/placement/me/coding/check', { platform, username: debounced }),
    enabled: !disabled && !!debounced && debounced === handle && valid && !trustSaved,
    staleTime: Infinity,
    retry: false,
  });

  let status: { tone: Tone; text: string };
  if (!handle) status = { tone: 'muted', text: 'Optional' };
  else if (!valid) status = { tone: 'danger', text: 'Just the username — letters, numbers, dot, underscore or dash' };
  else if (trustSaved && saved!.status === 'OK') status = { tone: 'ok', text: `Found · ${headline(saved!)}` };
  else if (trustSaved) status = { tone: 'danger', text: saved!.statusText ?? 'No public profile with this username' };
  else if (disabled) status = { tone: 'muted', text: saved?.statusText ?? 'Saved' };
  else if (debounced !== handle || live.isFetching) status = { tone: 'muted', text: 'Checking…' };
  else if (live.data?.found === true) status = { tone: 'ok', text: `Found · ${live.data.summary}` };
  else if (live.data && live.data.found === false) status = { tone: 'danger', text: live.data.message };
  else if (live.data) status = { tone: 'warn', text: live.data.message };
  else if (live.isError) status = { tone: 'warn', text: (live.error as Error).message || 'Couldn’t check right now — it’s checked again after you save' };
  else status = { tone: 'muted', text: 'Saved' };

  return (
    <div data-path={`certifications.coding.${platform}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line-soft px-3 py-2.5 last:border-b-0">
      <PlatformMark platform={platform} />
      <label htmlFor={id} className="w-[116px] text-135 font-semibold">
        {meta.name}
      </label>
      {disabled ? (
        <span className="min-w-[200px] flex-1 truncate font-mono text-13" title={handle || undefined}>
          {handle ? (
            <a href={saved?.profileUrl ?? `https://${meta.prefix}${encodeURIComponent(handle)}`} target="_blank" rel="noreferrer noopener" className="text-link hover:underline">
              {handle}
            </a>
          ) : (
            <span className="text-ink-5">Not added</span>
          )}
        </span>
      ) : (
        <span className={cx('flex h-9 min-w-[220px] flex-[1_1_260px] overflow-hidden rounded-7 border bg-white focus-within:border-accent focus-within:shadow-focus-soft', error || (handle && !valid) ? 'border-danger' : 'border-control')}>
          <span className="flex items-center whitespace-nowrap bg-subtle pl-2.5 pr-1 font-mono text-12 text-ink-4">{meta.prefix}</span>
          <input
            id={id}
            value={value}
            onChange={(e) => onChange(handleFromInput(e.target.value))}
            placeholder="username"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={!!error || (!!handle && !valid) || undefined}
            aria-describedby={`${id}-status`}
            className="h-[34px] min-w-0 flex-1 border-none bg-transparent pr-2.5 font-mono text-13 outline-none placeholder:text-ink-5"
          />
        </span>
      )}
      <span id={`${id}-status`} role="status" className={cx('flex min-w-[180px] flex-[1_1_200px] items-center gap-1.5 text-125', TONE[error ? 'danger' : status.tone])}>
        {(error ? 'danger' : status.tone) === 'ok' && <Icon name="check" size={13} />}
        {error ?? status.text}
      </span>
    </div>
  );
}
