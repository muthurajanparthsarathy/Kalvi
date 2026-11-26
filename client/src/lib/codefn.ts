/**
 * Function based programming questions: the teacher writes the contract (a name, what it gives back and what it takes)
 * and the student gets a file with that function already declared, to fill in. The starter below is what they see —
 * generated from the contract, never typed, so it can't drift from what the test driver calls.
 *
 * Keep the types in step with the server (modules/lms/questions.ts fnContract).
 */
import type { Language } from './coderun';

export const FN_TYPES = ['int', 'long', 'double', 'boolean', 'string', 'int[]', 'double[]', 'string[]'] as const;
export type FnType = (typeof FN_TYPES)[number];
export type FnParam = { name: string; type: FnType };
export type FnContract = { name: string; returns: FnType; params: FnParam[] };

export const FN_TYPE_LABEL: Record<FnType, string> = {
  int: 'int',
  long: 'long',
  double: 'double',
  boolean: 'boolean',
  string: 'string',
  'int[]': 'int[]',
  'double[]': 'double[]',
  'string[]': 'string[]',
};

export const emptyContract = (): FnContract => ({ name: '', returns: 'int', params: [] });

/** A name a function can actually have in every language we generate for. */
export const fnNameError = (name: string): string | null => {
  const n = name.trim();
  if (!n) return 'Give the function a name';
  if (!/^[A-Za-z_]\w*$/.test(n)) return 'Letters, numbers and _ only, not starting with a number';
  if (n.length > 60) return 'Keep it under 60 characters';
  return null;
};

/** How each type is written in each language. C arrays come with a length, so they are handled in `paramList`. */
const TYPE: Record<Language, Partial<Record<FnType, string>>> = {
  java: { int: 'int', long: 'long', double: 'double', boolean: 'boolean', string: 'String', 'int[]': 'int[]', 'double[]': 'double[]', 'string[]': 'String[]' },
  cpp: { int: 'int', long: 'long long', double: 'double', boolean: 'bool', string: 'std::string', 'int[]': 'std::vector<int>', 'double[]': 'std::vector<double>', 'string[]': 'std::vector<std::string>' },
  c: { int: 'int', long: 'long', double: 'double', boolean: 'int', string: 'char*', 'int[]': 'int*', 'double[]': 'double*', 'string[]': 'char**' },
  python: {},
  javascript: {},
  web: {},
};

/** What an unfinished function gives back, so the generated file still compiles. */
const BLANK: Record<Language, Partial<Record<FnType, string>>> = {
  java: { int: '0', long: '0', double: '0.0', boolean: 'false', string: '""', 'int[]': 'new int[0]', 'double[]': 'new double[0]', 'string[]': 'new String[0]' },
  cpp: { int: '0', long: '0', double: '0.0', boolean: 'false', string: '""', 'int[]': '{}', 'double[]': '{}', 'string[]': '{}' },
  c: { int: '0', long: '0', double: '0.0', boolean: '0', string: 'NULL', 'int[]': 'NULL', 'double[]': 'NULL', 'string[]': 'NULL' },
  python: {},
  javascript: {},
  web: {},
};

const isArray = (t: FnType) => t.endsWith('[]');
const HERE = 'Write your code here';

/** C has no array length, so each array parameter brings an `…_len` alongside it. */
function paramList(lang: Language, params: FnParam[]): string {
  if (lang === 'python' || lang === 'javascript' || lang === 'web') return params.map((p) => p.name).join(', ');
  const out: string[] = [];
  for (const p of params) {
    out.push(`${TYPE[lang][p.type] ?? 'int'} ${p.name}`);
    if (lang === 'c' && isArray(p.type)) out.push(`int ${p.name}_len`);
  }
  return out.join(', ');
}

/**
 * The file the student opens: their function, declared exactly as the contract says, with the body left for them.
 * An unnamed contract gives an empty string — there is nothing to generate yet.
 */
export function starterFor(lang: Language, fn: FnContract | null | undefined): string {
  const name = fn?.name.trim();
  if (!fn || !name) return '';
  const args = paramList(lang, fn.params);
  switch (lang) {
    case 'python':
      return `def ${name}(${args}):\n    # ${HERE}\n    pass\n`;
    case 'javascript':
      return `function ${name}(${args}) {\n  // ${HERE}\n}\n\nmodule.exports = ${name};\n`;
    case 'java':
      return `class Solution {\n    public ${TYPE.java[fn.returns]} ${name}(${args}) {\n        // ${HERE}\n        return ${BLANK.java[fn.returns]};\n    }\n}\n`;
    case 'cpp': {
      const uses = [fn.returns, ...fn.params.map((p) => p.type)];
      const heads = ['#include <vector>', '#include <string>'].filter((h) => (h.includes('vector') ? uses.some(isArray) : uses.includes('string') || uses.includes('string[]')));
      return `${heads.length ? `${heads.join('\n')}\n\n` : ''}${TYPE.cpp[fn.returns]} ${name}(${args}) {\n    // ${HERE}\n    return ${BLANK.cpp[fn.returns]};\n}\n`;
    }
    case 'c':
      return `${TYPE.c[fn.returns]} ${name}(${args}) {\n    /* ${HERE} */\n    return ${BLANK.c[fn.returns]};\n}\n`;
    default:
      return '';
  }
}

/** One line saying what the student has to write — shown under the contract. */
export function signatureOf(lang: Language, fn: FnContract | null | undefined): string {
  const name = fn?.name.trim();
  if (!fn || !name) return '';
  const args = paramList(lang, fn.params);
  if (lang === 'python' || lang === 'javascript') return `${name}(${args})`;
  return `${TYPE[lang][fn.returns] ?? ''} ${name}(${args})`.trim();
}
