/**
 * The HTML that written-in-the-browser text is allowed to hold — the editor's own tags and styles, pictures pasted in
 * as data and web links, and nothing else, whether it was typed, pasted or loaded back from the server. Everything
 * written with a formatting toolbar (notes, an exercise's description) goes through `cleanHtml` on the way in and on
 * the way out, so nothing else can ever reach the page.
 */
const TAGS = new Set(['P', 'DIV', 'BR', 'H1', 'H2', 'H3', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'UL', 'OL', 'LI', 'SPAN', 'FONT', 'IMG', 'BLOCKQUOTE', 'PRE', 'CODE', 'A', 'HR']);
/** Dropped with all that's in them. Any other tag not above is unwrapped: its text stays. */
const DROP = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'TEMPLATE', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'VIDEO', 'AUDIO', 'CANVAS', 'NOSCRIPT', 'TITLE', 'HEAD']);
const STYLES = ['color', 'background-color', 'font-family', 'text-align', 'font-weight', 'font-style', 'text-decoration', 'text-decoration-line'];
const PICTURE = /^data:image\/(png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i;

/** Written HTML, kept to the editor's own tags, styles, pictures (as data) and web links. */
export function cleanHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return '';
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html');
  const walk = (el: Element) => {
    for (const c of [...el.children]) {
      const tag = c.tagName.toUpperCase();
      if (DROP.has(tag)) {
        c.remove();
        continue;
      }
      if (!TAGS.has(tag)) {
        walk(c);
        c.replaceWith(...c.childNodes);
        continue;
      }
      for (const a of [...c.attributes]) {
        const n = a.name.toLowerCase();
        const keep = n === 'style' || (tag === 'FONT' && (n === 'color' || n === 'face')) || (tag === 'IMG' && (n === 'src' || n === 'alt')) || (tag === 'A' && n === 'href');
        if (!keep) c.removeAttribute(a.name);
      }
      if (tag === 'IMG' && !PICTURE.test(c.getAttribute('src') ?? '')) {
        c.remove();
        continue;
      }
      if (tag === 'A') {
        if (/^(https?:|mailto:)/i.test(c.getAttribute('href') ?? '')) {
          c.setAttribute('target', '_blank');
          c.setAttribute('rel', 'noreferrer noopener');
        } else c.removeAttribute('href');
      }
      if (c.hasAttribute('style')) {
        const s = (c as HTMLElement).style;
        const kept = STYLES.map((p) => [p, s.getPropertyValue(p)] as const).filter(([, v]) => v && !/url\(|expression|javascript:/i.test(v));
        if (kept.length) c.setAttribute('style', kept.map(([p, v]) => `${p}: ${v}`).join('; '));
        else c.removeAttribute('style');
      }
      walk(c);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML;
}

/** Written text with its formatting taken off — for counting what was typed, and for a one-line summary. */
export function plainText(html: string): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  doc.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
  doc.querySelectorAll('p, div, h1, h2, h3, li, blockquote, pre').forEach((b) => b.append('\n'));
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim();
}

/** Nothing was written: no words and no picture. */
export const isBlankHtml = (html: string | null | undefined) => !html || (!plainText(html) && !/<img\b/i.test(html));
