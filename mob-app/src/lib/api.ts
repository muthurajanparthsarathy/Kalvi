/**
 * Talks to the Kalvi server (the same Express API the web app uses). Sign-in sets a session cookie that the phone's
 * networking layer keeps and sends back on every request, so no token is stored here.
 *
 * Where the server is: EXPO_PUBLIC_API_URL if set (e.g. https://kalvi.college.edu/api), otherwise the computer running
 * the Expo dev server, port 4000 — the same machine `npm run dev` runs the Kalvi server on.
 */
import Constants from 'expo-constants';
import { Platform } from 'react-native';

function apiBase() {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  // In development the app is served by `expo start` on your computer — the Kalvi server runs there too.
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (host) return `http://${host}:4000/api`;
  return Platform.OS === 'android' ? 'http://10.0.2.2:4000/api' : 'http://localhost:4000/api';
}
export const API_BASE = apiBase();
/** The server only trusts sign-in / sign-out requests from the web app's origin. */
const TRUSTED_ORIGIN = process.env.EXPO_PUBLIC_WEB_ORIGIN ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { path: string; message: string }[],
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

async function request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
  const qs = query
    ? Object.entries(query)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&')
    : '';
  const headers: Record<string, string> = { Accept: 'application/json' };
  // A FormData body (file uploads) sets its own multipart content type and boundary.
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json';
  if (path.startsWith('/auth/')) headers.Origin = TRUSTED_ORIGIN;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}${qs ? `?${qs}` : ''}`, { method, headers, credentials: 'include', body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'Can’t reach the Kalvi server. Check your connection and try again.');
  }
  const text = await res.text();
  const json = text ? (() => { try { return JSON.parse(text); } catch { return null; } })() : null;
  if (!res.ok) {
    const e = json?.error ?? json ?? {};
    throw new ApiError(res.status, e.code ?? 'ERROR', e.message ?? `Something went wrong (${res.status})`, e.details);
  }
  return json as T;
}

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, undefined, query),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown = {}) => request<T>('PUT', path, body),
  del: <T>(path: string) => request<T>('DELETE', path),
  upload: <T>(path: string, form: FormData) => request<T>('POST', path, form),
};
/** Files (resume, JD) come back as /api/files?… links — make them absolute. */
export const fileUrl = (url: string) => (/^https?:/.test(url) ? url : `${API_BASE.replace(/\/api$/, '')}${url}`);
