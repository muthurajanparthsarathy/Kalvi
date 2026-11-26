/**
 * Function based questions: the driver. The student writes only the function; this wraps their file in a `main` that
 * reads the test case's input, calls the function and prints what it gives back — so an ordinary stdin / stdout test
 * case marks a function the same way it marks a whole program. Students never see this; it is added as the code runs.
 *
 * The input format, which the question form tells the teacher:
 *   · one parameter per line, in the order the contract declares them
 *   · an array parameter is one line, its values separated by spaces
 *   · a string parameter is the whole line, as it is
 * What it prints: the value returned — an array as one line separated by spaces, a boolean as true / false.
 *
 * Keep the types in step with the client (lib/codefn.ts).
 */
import type { Language } from './runner.js';

export type FnType = 'int' | 'long' | 'double' | 'boolean' | 'string' | 'int[]' | 'double[]' | 'string[]';
export type FnParam = { name: string; type: FnType };
export type FnContract = { name: string; returns: FnType; params: FnParam[] };

/** The languages whose driver has been run and checked. The rest are generated but unproven — see the note in the form. */
export const FN_LANGUAGES: Language[] = ['python', 'javascript', 'java', 'c', 'cpp'];

const isArray = (t: FnType) => t.endsWith('[]');
const of = (t: FnType) => t.replace('[]', '') as 'int' | 'long' | 'double' | 'boolean' | 'string';

/** Nothing to wrap: no contract, no name, or a language we don't drive. */
export function needsDriver(lang: Language, mode: string | null | undefined, fn: FnContract | null | undefined): fn is FnContract {
  return mode === 'function' && !!fn?.name.trim() && FN_LANGUAGES.includes(lang);
}

// ───────────── Python ─────────────

function pythonDriver(fn: FnContract): string {
  const read = fn.params.map((p) => {
    if (isArray(p.type)) {
      const cast = of(p.type) === 'string' ? '_t' : of(p.type) === 'double' ? 'float(_t)' : 'int(_t)';
      return `    ${p.name} = [${cast} for _t in _next().split()]`;
    }
    if (of(p.type) === 'string') return `    ${p.name} = _next()`;
    if (of(p.type) === 'double') return `    ${p.name} = float(_next() or 0)`;
    if (of(p.type) === 'boolean') return `    ${p.name} = _next().strip().lower() in ("1", "true", "yes")`;
    return `    ${p.name} = int(_next() or 0)`;
  });
  return [
    '',
    'def _kalvi_show(v):',
    '    if isinstance(v, bool):',
    '        return "true" if v else "false"',
    '    if isinstance(v, (list, tuple)):',
    '        return " ".join(_kalvi_show(x) for x in v)',
    '    return str(v)',
    '',
    '',
    'def _kalvi_main():',
    '    import sys',
    '    _lines = sys.stdin.read().split("\\n")',
    '    _at = [0]',
    '',
    '    def _next():',
    '        _at[0] += 1',
    '        return _lines[_at[0] - 1] if _at[0] - 1 < len(_lines) else ""',
    '',
    ...read,
    `    print(_kalvi_show(${fn.name}(${fn.params.map((p) => p.name).join(', ')})))`,
    '',
    '',
    '_kalvi_main()',
    '',
  ].join('\n');
}

// ───────────── JavaScript ─────────────

function jsDriver(fn: FnContract): string {
  const read = fn.params.map((p) => {
    if (isArray(p.type)) {
      const cast = of(p.type) === 'string' ? '(t) => t' : of(p.type) === 'double' ? 'Number' : '(t) => parseInt(t, 10)';
      return `  const ${p.name} = _next().split(/\\s+/).filter(Boolean).map(${cast});`;
    }
    if (of(p.type) === 'string') return `  const ${p.name} = _next();`;
    if (of(p.type) === 'double') return `  const ${p.name} = Number(_next() || 0);`;
    if (of(p.type) === 'boolean') return `  const ${p.name} = ['1', 'true', 'yes'].includes(_next().trim().toLowerCase());`;
    return `  const ${p.name} = parseInt(_next() || '0', 10);`;
  });
  return [
    '',
    'function _kalviShow(v) {',
    "  if (typeof v === 'boolean') return v ? 'true' : 'false';",
    "  if (Array.isArray(v)) return v.map(_kalviShow).join(' ');",
    '  return String(v);',
    '}',
    '',
    '(function _kalviMain() {',
    "  const _lines = require('fs').readFileSync(0, 'utf8').split('\\n');",
    '  let _at = 0;',
    "  const _next = () => (_at < _lines.length ? _lines[_at++] : ((_at += 1), ''));",
    ...read,
    `  console.log(_kalviShow(${fn.name}(${fn.params.map((p) => p.name).join(', ')})));`,
    '})();',
    '',
  ].join('\n');
}

// ───────────── Java ─────────────

const JAVA: Record<string, string> = { int: 'int', long: 'long', double: 'double', boolean: 'boolean', string: 'String' };

function javaDriver(fn: FnContract): string {
  const read = fn.params.map((p) => {
    const base = JAVA[of(p.type)]!;
    if (isArray(p.type)) {
      const parse = of(p.type) === 'string' ? '_parts[_j]' : of(p.type) === 'double' ? 'Double.parseDouble(_parts[_j])' : of(p.type) === 'long' ? 'Long.parseLong(_parts[_j])' : 'Integer.parseInt(_parts[_j])';
      return [
        `        String[] _parts_${p.name} = _next().trim().isEmpty() ? new String[0] : _next_done.trim().split("\\\\s+");`,
        `        ${base}[] ${p.name} = new ${base}[_parts_${p.name}.length];`,
        `        for (int _j = 0; _j < _parts_${p.name}.length; _j++) { String[] _parts = _parts_${p.name}; ${p.name}[_j] = ${parse}; }`,
      ].join('\n');
    }
    if (of(p.type) === 'string') return `        String ${p.name} = _next();`;
    if (of(p.type) === 'double') return `        double ${p.name} = Double.parseDouble(_or0(_next()));`;
    if (of(p.type) === 'long') return `        long ${p.name} = Long.parseLong(_or0(_next()));`;
    if (of(p.type) === 'boolean') return `        boolean ${p.name} = _truthy(_next());`;
    return `        int ${p.name} = Integer.parseInt(_or0(_next()));`;
  });
  const show = isArray(fn.returns)
    ? `        ${JAVA[of(fn.returns)]}[] _r = new Solution().${fn.name}(${fn.params.map((p) => p.name).join(', ')});\n        StringBuilder _sb = new StringBuilder();\n        for (int _j = 0; _j < _r.length; _j++) { if (_j > 0) _sb.append(' '); _sb.append(_r[_j]); }\n        System.out.println(_sb.toString());`
    : `        System.out.println(new Solution().${fn.name}(${fn.params.map((p) => p.name).join(', ')}));`;
  return [
    '',
    'import java.io.BufferedReader;',
    'import java.io.InputStreamReader;',
    '',
    'public class Main {',
    '    private static BufferedReader _in = new BufferedReader(new InputStreamReader(System.in));',
    '    private static String _next_done = "";',
    '',
    '    private static String _next() {',
    '        try { String _l = _in.readLine(); _next_done = _l == null ? "" : _l; } catch (Exception _e) { _next_done = ""; }',
    '        return _next_done;',
    '    }',
    '',
    '    private static String _or0(String _s) { return _s == null || _s.trim().isEmpty() ? "0" : _s.trim(); }',
    '',
    '    private static boolean _truthy(String _s) { String _t = _s == null ? "" : _s.trim().toLowerCase(); return _t.equals("1") || _t.equals("true") || _t.equals("yes"); }',
    '',
    '    public static void main(String[] _args) throws Exception {',
    ...read,
    show,
    '    }',
    '}',
    '',
  ].join('\n');
}

// ───────────── C++ ─────────────

const CPP: Record<string, string> = { int: 'int', long: 'long long', double: 'double', boolean: 'bool', string: 'std::string' };

function cppDriver(fn: FnContract): string {
  const read = fn.params.map((p) => {
    if (isArray(p.type)) {
      return [
        `    std::vector<${CPP[of(p.type)]}> ${p.name};`,
        '    {',
        '        std::string _line; std::getline(std::cin, _line); std::istringstream _ss(_line);',
        `        ${CPP[of(p.type)]} _v; while (_ss >> _v) ${p.name}.push_back(_v);`,
        '    }',
      ].join('\n');
    }
    if (of(p.type) === 'string') return `    std::string ${p.name}; std::getline(std::cin, ${p.name});`;
    return `    ${CPP[of(p.type)]} ${p.name}{}; { std::string _l; std::getline(std::cin, _l); std::istringstream _s(_l); _s >> ${p.name}; }`;
  });
  const show = isArray(fn.returns)
    ? `    auto _r = ${fn.name}(${fn.params.map((p) => p.name).join(', ')});\n    for (size_t _j = 0; _j < _r.size(); _j++) { if (_j) std::cout << ' '; std::cout << _r[_j]; }\n    std::cout << std::endl;`
    : fn.returns === 'boolean'
      ? `    std::cout << (${fn.name}(${fn.params.map((p) => p.name).join(', ')}) ? "true" : "false") << std::endl;`
      : `    std::cout << ${fn.name}(${fn.params.map((p) => p.name).join(', ')}) << std::endl;`;
  return ['', '#include <iostream>', '#include <sstream>', '#include <string>', '#include <vector>', '', 'int main() {', ...read, show, '    return 0;', '}', ''].join('\n');
}

// ───────────── C ─────────────

const C: Record<string, string> = { int: 'int', long: 'long', double: 'double', boolean: 'int', string: 'char*' };
const C_SCAN: Record<string, string> = { int: '%d', long: '%ld', double: '%lf', boolean: '%d' };

function cDriver(fn: FnContract): string {
  const read: string[] = [];
  for (const p of fn.params) {
    if (isArray(p.type)) {
      const base = C[of(p.type)]!;
      read.push(
        `    ${base} ${p.name}[1024]; int ${p.name}_len = 0;`,
        '    {',
        '        char _line[8192]; if (!fgets(_line, sizeof _line, stdin)) _line[0] = 0;',
        '        char *_tok = strtok(_line, " \\t\\r\\n");',
        `        while (_tok && ${p.name}_len < 1024) { ${p.name}[${p.name}_len++] = (${base}) ${of(p.type) === 'double' ? 'atof(_tok)' : 'atol(_tok)'}; _tok = strtok(NULL, " \\t\\r\\n"); }`,
        '    }',
      );
    } else if (of(p.type) === 'string') {
      read.push(`    char ${p.name}[8192]; if (!fgets(${p.name}, sizeof ${p.name}, stdin)) ${p.name}[0] = 0; ${p.name}[strcspn(${p.name}, "\\r\\n")] = 0;`);
    } else {
      read.push(`    ${C[of(p.type)]} ${p.name} = 0; { char _l[256]; if (fgets(_l, sizeof _l, stdin)) sscanf(_l, "${C_SCAN[of(p.type)]}", &${p.name}); }`);
    }
  }
  const args = fn.params.flatMap((p) => (isArray(p.type) ? [p.name, `${p.name}_len`] : [p.name])).join(', ');
  const call = `${fn.name}(${args})`;
  const show =
    fn.returns === 'boolean'
      ? `    printf("%s\\n", ${call} ? "true" : "false");`
      : fn.returns === 'string'
        ? `    { char *_r = ${call}; printf("%s\\n", _r ? _r : ""); }`
        : isArray(fn.returns)
          ? `    /* Arrays returned from C can't be sized by the driver — give the function a scalar return. */\n    printf("%s\\n", "");`
          : `    printf("${C_SCAN[of(fn.returns)] ?? '%d'}\\n", ${call});`;
  return ['', '#include <stdio.h>', '#include <stdlib.h>', '#include <string.h>', '', 'int main(void) {', ...read, show, '    return 0;', '}', ''].join('\n');
}

/** The student's file plus the driver that runs it — the whole program the runner compiles. */
export function withDriver(lang: Language, fn: FnContract, code: string): string {
  switch (lang) {
    case 'python':
      return `${code}\n${pythonDriver(fn)}`;
    case 'javascript':
      return `${code}\n${jsDriver(fn)}`;
    case 'java':
      return `${code}\n${javaDriver(fn)}`;
    case 'cpp':
      return `${code}\n${cppDriver(fn)}`;
    case 'c':
      return `${code}\n${cDriver(fn)}`;
    default:
      return code;
  }
}
