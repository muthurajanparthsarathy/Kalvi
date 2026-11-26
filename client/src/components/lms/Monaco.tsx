'use client';

/**
 * The code editor students and teachers write programs in — Monaco (VS Code's editor), as SmartCliff LMS uses
 * (@monaco-editor/react, which loads the editor itself from the jsDelivr CDN the first time). Syntax colours by language,
 * line numbers, brackets closed as they're typed, Tab indents; no minimap. With a test's security rules on, copy and
 * paste are blocked before the editor sees them (Lockdown.tsx).
 */
import Editor from '@monaco-editor/react';
import { Spinner } from '@/components/ui';
import { cx } from '@/lib/format';

/** Monaco's name for each language we write in. */
const MODE: Record<string, string> = { python: 'python', javascript: 'javascript', c: 'c', cpp: 'cpp', java: 'java', html: 'html', css: 'css', json: 'json', markdown: 'markdown', text: 'plaintext' };
/** A file's language, by its name. */
export function modeOf(name: string) {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  return ({ py: 'python', js: 'javascript', mjs: 'javascript', ts: 'javascript', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', java: 'java', html: 'html', htm: 'html', css: 'css', json: 'json', md: 'markdown' } as Record<string, string>)[ext] ?? 'text';
}

export function MonacoBox({
  value,
  onChange,
  language,
  label,
  height = 360,
  readOnly = false,
  light = false,
  fontSize = 14,
  className,
}: {
  value: string;
  onChange?: (v: string) => void;
  /** Ours (python, cpp …) or a file's (modeOf). */
  language: string;
  label: string;
  height?: number | string;
  readOnly?: boolean;
  /** Light, for a teacher's form; students get the dark editor, as in SmartCliff LMS. */
  light?: boolean;
  fontSize?: number;
  className?: string;
}) {
  return (
    <div aria-label={label} className={cx('overflow-hidden rounded-8 border', light ? 'border-control bg-white' : 'border-[#2A2D35] bg-[#1E1E1E]', className)} style={{ height }}>
      <Editor
        height="100%"
        language={MODE[language] ?? 'plaintext'}
        value={value}
        theme={light ? 'light' : 'vs-dark'}
        onChange={(v) => onChange?.(v ?? '')}
        loading={
          <span className={cx('flex items-center gap-2 text-12', light ? 'text-ink-3' : 'text-[#9DA3AE]')}>
            <Spinner size={14} /> Loading the editor…
          </span>
        }
        options={{
          readOnly,
          fontSize,
          tabSize: 4,
          insertSpaces: true,
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          automaticLayout: true,
          wordWrap: 'off',
          renderLineHighlight: 'line',
          padding: { top: 10, bottom: 10 },
          fontFamily: 'var(--font-geist-mono), Consolas, "Courier New", monospace',
          ariaLabel: label,
          contextmenu: !readOnly,
        }}
      />
    </div>
  );
}
