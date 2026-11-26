/**
 * A small syntax highlighter for the code a teacher writes into a lesson (Python, C, C++, Java, JavaScript …): enough to
 * colour keywords, strings, numbers and comments — not a parser. The code is split into tokens; joined, they give back
 * exactly the text that came in, so indentation and blank lines are kept as typed.
 */
export type TokenKind = 'plain' | 'keyword' | 'string' | 'number' | 'comment' | 'meta';
export type Token = { kind: TokenKind; text: string };

const KEYWORDS = new Set(
  [
    // Python
    'and as assert async await break class continue def del elif else except finally for from global if import in is lambda',
    'match case nonlocal not or pass raise return try while with yield None True False self',
    // C, C++, Java, JavaScript, TypeScript
    'auto bool boolean char const default delete do double enum extends final float function goto implements int interface',
    'let long namespace new null package private protected public short signed sizeof static struct super switch template',
    'this throw throws true false typedef typename undefined union unsigned using var void volatile catch export string',
  ]
    .join(' ')
    .split(' '),
);

/** Languages whose comments start with #. With no language given, code without braces or semicolons is taken as one. */
const HASH_COMMENTS = /^(py|python\d?|rb|ruby|sh|bash|shell|zsh|r|perl|pl|yaml|yml|toml)$/i;
/** Languages with a C preprocessor: a line starting with # is a directive (#include), not a comment. */
const C_LIKE = /^(c|c\+\+|cpp|cc|h|hpp|objective-?c|c#|cs)$/i;

export function tokenize(code: string, lang = ''): Token[] {
  const l = lang.trim().toLowerCase();
  const hash = HASH_COMMENTS.test(l) || (!l && !/[;{}]/.test(code));
  const directives = C_LIKE.test(l) || (!l && /^\s*#\s*(include|define|pragma|ifn?def|endif)\b/m.test(code));
  const slash = !hash;
  const parts = [
    hash ? String.raw`(?<comment>#[^\n]*)` : '',
    slash ? String.raw`(?<comment2>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|(?![\s\S])))` : '',
    directives ? String.raw`(?<meta>^[ \t]*#[ \t]*[a-z]+[^\n]*)` : '',
    String.raw`(?<string>"""[\s\S]*?(?:"""|(?![\s\S]))|'''[\s\S]*?(?:'''|(?![\s\S]))|\b[rbfuRBFU]{1,2}(?="|')(?:"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)|"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|` + '`(?:\\\\.|[^`\\\\])*`?)',
    String.raw`(?<number>\b(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b)`,
    String.raw`(?<word>[A-Za-z_]\w*)`,
  ].filter(Boolean);
  const re = new RegExp(parts.join('|'), 'gm');
  const out: Token[] = [];
  const push = (kind: TokenKind, text: string) => {
    const last = out[out.length - 1];
    if (last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let at = 0;
  for (const m of code.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > at) push('plain', code.slice(at, i));
    const g = m.groups ?? {};
    const text = m[0];
    if (g.comment != null || g.comment2 != null) push('comment', text);
    else if (g.meta != null) push('meta', text);
    else if (g.string != null) {
      // A string prefix (f"…", r'…') is part of the string.
      push('string', text);
    } else if (g.number != null) push('number', text);
    else if (g.word != null) push(KEYWORDS.has(text) ? 'keyword' : 'plain', text);
    else push('plain', text);
    at = i + text.length;
    // An empty match can't happen (every alternative takes a character), but never loop on one.
    if (!text.length) break;
  }
  if (at < code.length) push('plain', code.slice(at));
  return out;
}
