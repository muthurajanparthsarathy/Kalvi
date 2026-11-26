'use client';

/**
 * A small formatting editor and the view that shows what it wrote: bold, italic, underline, headings, lists, code, a
 * link, a picture and clear formatting, with how much has been typed against its limit. What it writes is HTML kept to
 * the handful of tags in lib/richText — pasted markup is cleaned on the way in, and `RichTextView` cleans it again
 * before it reaches the page.
 */
import { useEffect, useRef, useState } from 'react';
import { cleanHtml, plainText } from '@/lib/richText';
import { cx } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icons';

/** How written text is laid out wherever it's shown — headings, lists, code and pictures. */
export const RICH_PROSE =
  '[&_h1]:mb-1.5 [&_h1]:mt-2 [&_h1]:text-16 [&_h1]:font-semibold [&_h2]:mb-1.5 [&_h2]:mt-2 [&_h2]:text-15 [&_h2]:font-semibold [&_h3]:mb-1 [&_h3]:mt-2 [&_h3]:font-semibold ' +
  '[&_p]:mb-1.5 [&_ul]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mb-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-0.5 ' +
  '[&_a]:text-link [&_a]:underline [&_img]:my-1.5 [&_img]:max-w-full [&_img]:rounded-8 ' +
  '[&_code]:rounded-4 [&_code]:bg-shell [&_code]:px-1 [&_code]:font-mono [&_code]:text-[.92em] ' +
  '[&_pre]:mb-1.5 [&_pre]:overflow-auto [&_pre]:rounded-8 [&_pre]:bg-shell [&_pre]:p-2 [&_pre]:font-mono [&_pre]:text-[.92em] ' +
  '[&_blockquote]:border-l-2 [&_blockquote]:border-control [&_blockquote]:pl-2.5 [&_blockquote]:text-ink-2 [&>*:last-child]:mb-0';

/** Whether anything in here was ever written with a toolbar — text typed before this had one has no tags at all. */
const hasMarkup = (s: string) => /<[a-z][\s\S]*>/i.test(s);

/**
 * Written text, shown. Cleaned again here — what's stored was written in a browser, so it's never trusted as it is.
 * Plain text from before the toolbar (and anything a person typed with no formatting) keeps its line breaks instead.
 */
export function RichTextView({ html, className }: { html: string; className?: string }) {
  const [safe, setSafe] = useState('');
  const plain = !hasMarkup(html);
  // DOMParser is the browser's, so the cleaning waits for the client; the server renders the words as they are.
  useEffect(() => setSafe(plain ? '' : cleanHtml(html)), [html, plain]);
  if (plain) return html.trim() ? <p className={cx('whitespace-pre-wrap', className)}>{html}</p> : null;
  if (!safe) return null;
  return <div className={cx(RICH_PROSE, className)} dangerouslySetInnerHTML={{ __html: safe }} />;
}

function Tool({ label, icon, text, on, title, onPress }: { label: string; icon?: IconName; text?: string; on?: boolean; title: string; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on}
      title={title}
      // The selection has to survive the click, so the button never takes focus.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onPress}
      className={cx('inline-flex h-7 min-w-7 items-center justify-center rounded-6 px-1.5 text-12 transition-colors', on ? 'bg-accent-wash text-accent-ink' : 'text-ink-2 hover:bg-shell')}
    >
      {icon ? <Icon name={icon} size={14} /> : <span className={cx(label === 'Bold' && 'font-bold', label === 'Italic' && 'italic', label === 'Underline' && 'underline')}>{text}</span>}
    </button>
  );
}

export function RichTextEditor({
  value,
  onChange,
  placeholder,
  id,
  maxChars = 5000,
  minHeight = 150,
  invalid,
  'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  id?: string;
  /** Counted on the words, not the markup. */
  maxChars?: number;
  minHeight?: number;
  invalid?: boolean;
  'aria-label'?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [marks, setMarks] = useState({ bold: false, italic: false, underline: false, ul: false, ol: false, block: 'p' });
  const [chars, setChars] = useState(() => plainText(value).length);

  // The box is uncontrolled while it has focus — writing into it from `value` would move the caret to the end.
  useEffect(() => {
    const el = box.current;
    if (!el || document.activeElement === el) return;
    const next = cleanHtml(value);
    if (el.innerHTML !== next) el.innerHTML = next;
    setChars(plainText(value).length);
  }, [value]);

  useEffect(() => {
    const read = () => {
      const el = box.current;
      if (!el || !el.contains(document.getSelection()?.anchorNode ?? null)) return;
      const state = (c: string) => {
        try {
          return document.queryCommandState(c);
        } catch {
          return false;
        }
      };
      let block = 'p';
      try {
        block = String(document.queryCommandValue('formatBlock') || 'p').toLowerCase().replace(/[<>]/g, '');
      } catch {
        /* not known here */
      }
      setMarks({ bold: state('bold'), italic: state('italic'), underline: state('underline'), ul: state('insertUnorderedList'), ol: state('insertOrderedList'), block });
    };
    document.addEventListener('selectionchange', read);
    return () => document.removeEventListener('selectionchange', read);
  }, []);

  const changed = () => {
    const html = box.current?.innerHTML ?? '';
    setChars(plainText(html).length);
    onChange(html);
  };
  const exec = (cmd: string, v?: string) => {
    box.current?.focus();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(cmd, false, v);
    changed();
  };
  const over = chars > maxChars;

  return (
    <div className={cx('overflow-hidden rounded-8 border bg-white', invalid || over ? 'border-danger' : 'border-control focus-within:border-accent focus-within:shadow-focus-soft')}>
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b border-line-soft bg-subtle px-1.5 py-1">
        <Tool label="Bold" text="B" on={marks.bold} title="Bold" onPress={() => exec('bold')} />
        <Tool label="Italic" text="I" on={marks.italic} title="Italic" onPress={() => exec('italic')} />
        <Tool label="Underline" text="U" on={marks.underline} title="Underline" onPress={() => exec('underline')} />
        <span className="mx-1 h-4 w-px bg-line" />
        {(['h2', 'h3'] as const).map((b) => (
          <Tool key={b} label={`Heading ${b[1]}`} text={b.toUpperCase()} on={marks.block === b} title={`Heading ${b[1]}`} onPress={() => exec('formatBlock', marks.block === b ? '<p>' : `<${b}>`)} />
        ))}
        <span className="mx-1 h-4 w-px bg-line" />
        <Tool label="Bulleted list" text="• —" on={marks.ul} title="Bulleted list" onPress={() => exec('insertUnorderedList')} />
        <Tool label="Numbered list" text="1." on={marks.ol} title="Numbered list" onPress={() => exec('insertOrderedList')} />
        <span className="mx-1 h-4 w-px bg-line" />
        <Tool label="Code" icon="code" title="Code" onPress={() => exec('formatBlock', marks.block === 'pre' ? '<p>' : '<pre>')} />
        <Tool
          label="Link"
          icon="external"
          title="Add a link"
          onPress={() => {
            const href = window.prompt('Link address');
            if (href && /^(https?:|mailto:)/i.test(href)) exec('createLink', href);
          }}
        />
        <Tool label="Clear formatting" text="Clear" title="Clear formatting" onPress={() => (exec('removeFormat'), exec('formatBlock', '<p>'))} />
      </div>
      <div
        ref={box}
        id={id}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        aria-invalid={invalid || over || undefined}
        data-placeholder={placeholder}
        onInput={changed}
        onBlur={changed}
        onPaste={(e) => {
          e.preventDefault();
          const html = e.clipboardData.getData('text/html');
          if (html) exec('insertHTML', cleanHtml(html));
          else exec('insertText', e.clipboardData.getData('text/plain'));
        }}
        style={{ minHeight }}
        className={cx(
          RICH_PROSE,
          'max-h-[340px] overflow-auto px-3 py-2.5 text-13 leading-relaxed text-ink outline-none',
          'empty:before:text-ink-4 empty:before:content-[attr(data-placeholder)] [&[data-empty]]:before:text-ink-4',
        )}
      />
      <div className="flex items-center justify-between border-t border-line-soft bg-subtle px-3 py-1 text-11 text-ink-4">
        <span>Headings, lists, code and links are kept.</span>
        <span className={cx('num', over && 'font-semibold text-danger')}>
          {chars.toLocaleString()} / {maxChars.toLocaleString()}
        </span>
      </div>
    </div>
  );
}
