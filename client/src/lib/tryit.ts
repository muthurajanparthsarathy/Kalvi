/**
 * Try it yourself (as W3Schools offers it): a code snippet on a Notion page opened in its own tab, in the editor and
 * compiler students answer assignments in — a program (Python, C, C++, Java, JavaScript) in the code editor with its
 * live console; a web page (HTML, CSS) in the front-end editor with its preview. The snippet goes to the new tab through
 * this browser's storage (it can be long for an address), under a key of its own.
 */
import type { Language } from './coderun';

export type TrySnippet = { lang: Language; code: string; title: string; /** Where it's from — Course › Module › Topic › Tab. */ where?: string[] };

/** A snippet's language, from what its section says (Python, C++, JavaScript, HTML …) — null: nothing to run it in. */
export function tryLanguage(label: string): Language | null {
  const l = label.trim().toLowerCase().replace(/\s+/g, '');
  if (!l) return null;
  if (l === 'python' || l === 'py' || l === 'python3') return 'python';
  if (l === 'c') return 'c';
  if (l === 'c++' || l === 'cpp') return 'cpp';
  if (l === 'java') return 'java';
  if (l === 'javascript' || l === 'js' || l === 'node' || l === 'node.js') return 'javascript';
  if (l === 'html' || l === 'css' || l === 'html/css' || l === 'web' || l === 'html/css/js') return 'web';
  return null;
}

const KEY = 'kalvi-try-';

/** Opens a snippet in a new tab, ready to run. */
export function openTry(snippet: TrySnippet) {
  const id = Math.random().toString(36).slice(2, 10);
  try {
    // Old ones go: only a few are kept.
    const old = Object.keys(localStorage).filter((k) => k.startsWith(KEY));
    for (const k of old.slice(0, Math.max(0, old.length - 9))) localStorage.removeItem(k);
    localStorage.setItem(KEY + id, JSON.stringify(snippet));
  } catch {
    // Storage blocked: the new tab says the snippet couldn't be opened.
  }
  window.open(`/try/${id}`, '_blank', 'noopener');
}

export function readTry(id: string): TrySnippet | null {
  try {
    const raw = localStorage.getItem(KEY + id);
    return raw ? (JSON.parse(raw) as TrySnippet) : null;
  } catch {
    return null;
  }
}
