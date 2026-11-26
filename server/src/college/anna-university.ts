/**
 * Anna University's official curricula for affiliated colleges, read from the Centre for Academic Courses site
 * (https://cac.annauniv.edu). Nothing is copied ahead of time — a college admin picks a regulation and a programme,
 * and the PDF is fetched then.
 *   - the home page links one listing page per regulation: ai_ug_cands_2025ft.html (UG · 2025 · full time),
 *     revision_ai_ug_cands_2025ft.html (its revisions), ai_pg_cands_2021pt.html …
 *   - a listing page groups programme PDFs under "Faculty of …" headings.
 * Only this site is ever fetched (no other address can be passed in).
 */
import { errors } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export const AU_HOST = 'cac.annauniv.edu';
const HOME = `https://${AU_HOST}/`;
const TIMEOUT = 45_000;
const MAX_PDF = 40 * 1024 * 1024;

export type OfficialRegulation = { key: string; level: 'UG' | 'PG'; year: number; mode: 'FT' | 'PT'; revision: boolean; url: string; label: string };
export type OfficialProgramme = { section: string | null; faculty: string | null; title: string; url: string };
export type OfficialListing = { heading: string | null; batchFrom: number | null; revision: { number: number; year: number } | null; programmes: OfficialProgramme[] };

const cache = new Map<string, { at: number; value: unknown }>();
async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Only the official site, over https. */
export function officialUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw errors.badRequest('That isn’t a web address');
  }
  if (u.protocol !== 'https:' || u.hostname !== AU_HOST) throw errors.badRequest(`Only Anna University’s official site (${AU_HOST}) can be read`);
  return u;
}

/** The site sometimes drops a connection when asked twice in a row — try again gently (2 s, then 5 s). */
async function get(url: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { ...init, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT), headers: { 'user-agent': 'Kalvi college app (curriculum reader)' } });
      if (new URL(res.url).hostname !== AU_HOST) throw errors.badRequest('The official site sent us somewhere else');
      if (res.status >= 500 && attempt < 2) throw new Error(`status ${res.status}`);
      return res;
    } catch (e) {
      if ((e as { status?: number }).status) throw e;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, attempt ? 5000 : 2000));
        continue;
      }
      logger.warn({ err: e, url }, 'anna university site unreachable');
      throw errors.badRequest('Anna University’s site isn’t answering right now — try again in a while, or upload the PDF instead');
    }
  }
}

async function page(url: string): Promise<string> {
  const res = await get(url);
  if (!res.ok) throw errors.badRequest(`Anna University’s site answered ${res.status} for that page`);
  return res.text();
}

const decode = (s: string) =>
  s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;|&rsquo;/g, '’')
    .replace(/&quot;/g, '"')
    .replace(/&ndash;/g, '–')
    .replace(/\s+/g, ' ')
    .trim();

/** Every regulation the site lists curricula for (affiliated colleges), newest first. */
export function officialRegulations(): Promise<OfficialRegulation[]> {
  return cached('regs', 6 * 3600_000, async () => {
    const html = await page(HOME);
    const out = new Map<string, OfficialRegulation>();
    for (const m of html.matchAll(/href="([^"]*?(revision_)?ai_(ug|pg)_cands_(\d{4})(ft|pt)\.html)"/gi)) {
      const [, href, rev, level, year, mode] = m;
      const url = new URL(href!, HOME).toString();
      const L = level!.toUpperCase() as 'UG' | 'PG';
      const M = mode!.toUpperCase() as 'FT' | 'PT';
      const key = `${L}-${year}-${M}${rev ? '-rev' : ''}`;
      const label = `${L === 'UG' ? 'B.E. / B.Tech. / B.Arch.' : 'M.E. / M.Tech. / MBA / MCA'} · Regulations ${year}${M === 'PT' ? ' · part time' : ''}${rev ? ' · revisions' : ''}`;
      out.set(key, { key, level: L, year: Number(year), mode: M, revision: !!rev, url, label });
    }
    return [...out.values()].sort((a, b) => b.year - a.year || a.level.localeCompare(b.level) || a.mode.localeCompare(b.mode) || Number(a.revision) - Number(b.revision));
  });
}

/** The programme PDFs on one regulation's listing page, grouped as the site shows them (section → faculty). */
export function officialListing(listingUrl: string): Promise<OfficialListing> {
  const u = officialUrl(listingUrl);
  return cached(`list:${u}`, 6 * 3600_000, async () => {
    const html = await page(u.toString());
    const programmes: OfficialProgramme[] = [];
    let faculty: string | null = null;
    let section: string | null = null;
    let heading: string | null = null;
    const re = /(Faculty of [^<]{3,80})|<a\b[^>]*href="([^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>|>([^<>]{0,160}curricul[a-z]*\s*(?:&amp;|&|and)\s*syllabi[^<>]{0,160})</gi;
    for (const m of html.matchAll(re)) {
      if (m[4]) {
        // "Revised - R-2021[CBCS] Curriculum & Syllabi" / "… - I Year Students (2025 - 2026 Batch) - R 2025"
        const t = decode(m[4]);
        if (!/[a-z]{3}/i.test(t) || /^curriculum and syllabi$/i.test(t)) continue;
        section = t;
        heading ??= t;
        faculty = null;
        continue;
      }
      if (m[1]) {
        faculty = decode(m[1]);
        continue;
      }
      const href = m[2]!;
      // Programme curricula only (not calendars, minutes, regulation rules or value-added courses).
      if (!/af(ug|pg)_/i.test(href) || /calender|calendar|minutes|\/reg\/|vac/i.test(href)) continue;
      const title = decode(m[3]!);
      if (!title || title.length < 3) continue;
      const url = new URL(href, u).toString();
      if (programmes.some((p) => p.url === url)) continue;
      programmes.push({ section, faculty, title, url });
    }
    const all = programmes.map((p) => p.section ?? '').join(' ') + ' ' + (heading ?? '');
    const batch = all.match(/\((\d{4})\s*[-–]\s*\d{4}\s*batch\)/i);
    const rev = all.match(/revision\s*(\d+)\s*,\s*(\d{4})/i);
    return { heading, batchFrom: batch ? Number(batch[1]) : null, revision: rev ? { number: Number(rev[1]), year: Number(rev[2]) } : null, programmes };
  });
}

/** Cheap "has it changed?" — the file's ETag / Last-Modified, without downloading it. */
export async function officialStamp(url: string): Promise<string | null> {
  const res = await get(officialUrl(url).toString(), { method: 'HEAD' });
  if (!res.ok) throw errors.badRequest(`Anna University’s site answered ${res.status} for that file`);
  return stampOf(res);
}

const stampOf = (res: Response) => [res.headers.get('etag'), res.headers.get('last-modified'), res.headers.get('content-length')].filter(Boolean).join(' · ') || null;

/** Download one programme PDF. */
export async function officialPdf(url: string): Promise<{ buffer: Buffer; stamp: string | null }> {
  const res = await get(officialUrl(url).toString());
  if (res.status === 404) throw errors.badRequest('That PDF is no longer on Anna University’s site — the list may have changed; pick the programme again');
  if (!res.ok) throw errors.badRequest(`Anna University’s site answered ${res.status} for that file`);
  const size = Number(res.headers.get('content-length') ?? 0);
  if (size > MAX_PDF) throw errors.badRequest('That PDF is too large to read here');
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length > MAX_PDF) throw errors.badRequest('That PDF is too large to read here');
  if (buffer.subarray(0, 5).toString() !== '%PDF-') throw errors.badRequest('Anna University’s site didn’t send a PDF for that link');
  return { buffer, stamp: stampOf(res) };
}
