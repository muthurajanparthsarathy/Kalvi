/**
 * Dev only: rebuilds the outline of PF101 · Python Foundation (RVS College) as Module → Topic → Subtopic in three parts —
 * Foundations, Data Structures, Functions, Files and OOP — and gives every topic an assignment (practice questions) and
 * an assessment (topic test), MCQ, made with the LMS's own services so every rule applies.
 *   - The course's level names become Module / Topic / Subtopic (was "Modlule" / "Topic").
 *   - Kept, moved onto the new outline: the activities EX101–EX106 (with their hand-ins), the old items' tab pages
 *     (Learn, Why …) and the PPT. Then the old outline items are removed.
 *   - Students aren't sent a notice for each new activity.
 * Runs once: it stops if the course already has a "Foundations" module. Refuses to run in production.
 *   npx tsx --env-file=.env scripts/python-foundation-outline.ts
 */
import { prisma } from '../src/db/prisma.js';
import { loadModules } from '../src/core/modules/registry.js';
import { loadAccess } from '../src/core/permissions/access.js';
import { clock } from '../src/lib/clock.js';
import type { Ctx } from '../src/modules/lms/common.js';
import * as content from '../src/modules/lms/content.js';

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to change demo LMS data in production.');
  process.exit(1);
}

const COURSE = 'cmw8p7vwm0047ekus8fquegdx';
const ACTOR = 'latha.08@rvscollege.test';

/** [prompt, choices, right choice, explanation?] — or a true / false: [prompt, answer, explanation?]. */
type Mcq = [string, string[], number, string?];
type Tf = [string, boolean, string?];
type Q = Mcq | Tf;
type Topic = { title: string; subs: string[]; asg: Q[]; test: Q[] };

const OUTLINE: Array<{ module: string; level: 'BEGINNER' | 'INTERMEDIATE'; topics: Topic[] }> = [
  {
    module: 'Foundations',
    level: 'BEGINNER',
    topics: [
      {
        title: 'Python Basics and Execution Environment',
        subs: ['What is Python', 'Why Python is easy to learn', 'How Python executes code', 'Python Interactive Mode vs Script Mode', 'Python Block Structure and Indentation', 'Comments in Python', 'First Python Program (Hello World)'],
        asg: [
          ['Python is an ___ language: its code is run by the interpreter.', ['Assembly', 'Interpreted', 'Machine', 'Markup'], 1, 'CPython compiles your source to bytecode and runs it in its virtual machine — no separate compile step for you.'],
          ['In Python, indentation decides which statements belong to a block.', true, 'Python uses indentation, not braces, to mark blocks.'],
          ['Which symbol starts a single-line comment in Python?', ['//', '#', '/*', '--'], 1, 'Everything after # on a line is ignored.'],
          ["What does print('Hello, World!') show?", ['Hello, World!', "'Hello, World!'", 'print Hello', 'Nothing'], 0, 'print shows the text without its quotes.'],
        ],
        test: [
          ['Which file extension do Python scripts use?', ['.pt', '.py', '.pyt', '.python'], 1],
          ['What is the prompt of the Python interactive shell?', ['$', '>>>', 'C:\\>', '#'], 1, 'The shell waits for a statement at >>>.'],
          ['Python source is compiled to bytecode before the virtual machine runs it.', true],
          ["What happens if a block's lines are indented inconsistently?", ['Python fixes it', 'IndentationError', 'The block is skipped', 'It runs slower'], 1],
          ['Which of these is a reason Python is easy to learn?', ['Mandatory type declarations', 'Readable, English-like syntax', 'Manual memory management', 'A semicolon on every line'], 1],
        ],
      },
      {
        title: 'Variables and Dynamic Typing',
        subs: ['Creating variables and assignment', 'Naming rules and conventions', 'Dynamic typing', 'Multiple assignment and swapping', 'type() and id()'],
        asg: [
          ['Which is a valid variable name?', ['2total', 'total_2', 'total-2', 'class'], 1, 'Names start with a letter or _, use letters, digits and _, and can’t be keywords.'],
          ['A Python variable can hold an int and later a str.', true, 'Python is dynamically typed: the type belongs to the value, not the name.'],
          ['After a, b = 3, 5 and then a, b = b, a — what is a?', ['3', '5', '8', 'Error'], 1, 'Tuple unpacking swaps the two values.'],
          ['What does type(3.0) return?', ["<class 'int'>", "<class 'float'>", "<class 'str'>", "<class 'double'>"], 1],
        ],
        test: [
          ["x = 10, then x = 'ten' — what is type(x) now?", ['int', 'str', 'Error', 'None'], 1],
          ['Which name follows PEP 8 style for a variable?', ['TotalMarks', 'totalMarks', 'total_marks', 'TOTAL-MARKS'], 2, 'Variables are written in snake_case.'],
          ['Names are case-sensitive: Age and age are different variables.', true],
          ['What does x = y = 0 do?', ['Error', 'Both x and y become 0', 'Only y becomes 0', 'Compares x and y'], 1],
          ['Which is a keyword, so it can’t be a variable name?', ['value', 'for', 'data', 'item'], 1],
        ],
      },
      {
        title: 'Data Types as Values',
        subs: ['Numbers: int and float', 'Strings (str)', 'Booleans (bool)', 'None', 'Type conversion'],
        asg: [
          ["What does int('42') + 1 give?", ["'421'", '43', 'Error', '42.1'], 1],
          ['What is the type of True?', ['str', 'int', 'bool', 'None'], 2],
          ['None means “no value” and is the only value of its type.', true],
          ["What does str(5) + '5' give?", ['10', "'55'", 'Error', '55 (an int)'], 1],
        ],
        test: [
          ['What is 7 / 2 in Python 3?', ['3', '3.5', '4', '3.0'], 1, '/ always gives a float.'],
          ["What does float('2.5') * 2 give?", ['5.0', "'2.52.5'", 'Error', '5'], 0],
          ['What does int(3.9) give?', ['4', '3', '3.9', 'Error'], 1, 'int() cuts off the fraction.'],
          ["bool(0) is False and bool('0') is True.", true, '0 is falsy; any non-empty string is truthy.'],
          ['What does type(None) show?', ["<class 'NoneType'>", "<class 'null'>", "<class 'None'>", 'Error'], 0],
        ],
      },
      {
        title: 'Operators and Expression Evaluation',
        subs: ['Arithmetic operators', 'Comparison operators', 'Logical operators', 'Assignment operators', 'Operator precedence'],
        asg: [
          ['What is 17 // 5?', ['3', '3.4', '2', '4'], 0, '// is floor division.'],
          ['What is 2 ** 3?', ['6', '8', '9', '5'], 1],
          ['What does 3 + 4 * 2 evaluate to?', ['14', '11', '10', '24'], 1, '* is done before +.'],
          ['and gives True only when both sides are True.', true],
        ],
        test: [
          ['What is 17 % 5?', ['3', '2', '3.4', '5'], 1],
          ['x = 5, then x += 3 — what is x?', ['3', '8', '53', '5'], 1],
          ['What does not (5 > 3) give?', ['True', 'False', '5', 'Error'], 1],
          ['What is (2 + 3) * 4 ** 2?', ['400', '80', '100', '40'], 1, '** first: 4 ** 2 = 16, then 5 * 16 = 80.'],
          ['== compares two values; = assigns one.', true],
        ],
      },
      {
        title: 'Input and Output',
        subs: ['Reading input with input()', 'Converting input to numbers', 'print() with sep and end', 'Formatted output with f-strings'],
        asg: [
          ['What type does input() return?', ['int', 'str', 'float', 'Whatever was typed'], 1],
          ["What does print('a', 'b', sep='-') show?", ['a b', 'a-b', 'ab', 'a-b-'], 1],
          ["name = 'Asha' — which prints Hello Asha?", ["print('Hello {name}')", "print(f'Hello {name}')", "print('Hello' + name)", 'print(Hello, name)'], 1],
          ["print('x', end='') keeps the cursor on the same line.", true],
        ],
        test: [
          ['How do you read a whole number from the user?', ['input(int)', 'int(input())', 'number(input())', 'input().int'], 1],
          ['What does print(1, 2, 3) show?', ['123', '1 2 3', '1,2,3', '(1, 2, 3)'], 1],
          ["What does f'{3 * 4}' give?", ["'3 * 4'", "'12'", '12 (an int)', 'Error'], 1],
          ["What does print('Hi', end='!') show?", ['Hi', 'Hi!', 'Hi on one line, ! on the next', '!Hi'], 1],
          ['a, b = map(int, input().split()) reads two numbers typed on one line.', true],
        ],
      },
      {
        title: 'Conditional Statements',
        subs: ['if statement', 'if-else', 'if-elif-else ladder', 'Nested conditions', 'Conditional expressions'],
        asg: [
          ["x = 7; if x > 5: print('big') else: print('small') — what prints?", ['big', 'small', 'Nothing', 'Error'], 0],
          ['How many branches of an if-elif-else chain run?', ['All that match', 'Only the first that matches', 'The last one', 'None'], 1],
          ["What does 'even' if 4 % 2 == 0 else 'odd' give?", ["'even'", "'odd'", 'True', 'Error'], 0],
          ['An if block needs at least one statement (pass counts as one).', true],
        ],
        test: [
          ["marks = 72; if marks >= 90: 'A' elif marks >= 70: 'B' else: 'C' — which grade?", ['A', 'B', 'C', 'None'], 1],
          ['Which keyword checks another condition after if?', ['else if', 'elif', 'elseif', 'then'], 1],
          ['else needs a condition after it.', false, 'else takes no condition — it runs when nothing above matched.'],
          ["n = 0; if n: print('yes') else: print('no') — what prints?", ['yes', 'no', '0', 'Error'], 1, '0 is falsy.'],
          ['Which condition checks that x is between 1 and 10?', ['1 < x < 10', '1 < x and < 10', 'x in 1..10', 'between(x, 1, 10)'], 0],
        ],
      },
      {
        title: 'For Loop',
        subs: ['Looping with range()', 'Looping over strings and lists', 'Nested for loops', 'enumerate() and zip()'],
        asg: [
          ['What does list(range(3)) give?', ['[1, 2, 3]', '[0, 1, 2]', '[0, 1, 2, 3]', '[3]'], 1],
          ['How many times does for i in range(2, 10, 2) run?', ['4', '5', '8', '10'], 0, '2, 4, 6, 8.'],
          ["for ch in 'abc': print(ch) — how many lines print?", ['1', '3', '4', '0'], 1],
          ['enumerate(items) gives each item with its index.', true],
        ],
        test: [
          ['What is the sum of i for i in range(1, 5)?', ['10', '15', '5', '4'], 0, '1 + 2 + 3 + 4.'],
          ['What does range(5, 0, -1) produce?', ['5 4 3 2 1', '5 4 3 2 1 0', '0 1 2 3 4', 'Nothing'], 0],
          ['Two nested loops over range(3) — how many times does the inner body run?', ['3', '6', '9', '27'], 2],
          ['range(10) includes 10.', false],
          ["What does zip([1, 2], ['a', 'b']) pair up?", ["(1, 'a') and (2, 'b')", "(1, 2) and ('a', 'b')", '1a and 2b', 'Error'], 0],
        ],
      },
      {
        title: 'While Loop',
        subs: ['while loop basics', 'Counters and accumulators', 'Sentinel-controlled loops', 'Avoiding infinite loops'],
        asg: [
          ['i = 0; while i < 3: i += 1 — what is i after the loop?', ['2', '3', '4', '0'], 1],
          ['A while loop runs as long as its condition stays True.', true],
          ['What happens if a while loop’s condition never becomes False?', ['It stops after 100 runs', 'It runs forever (an infinite loop)', 'SyntaxError', 'It is skipped'], 1],
          ['Which loop fits “keep reading numbers until the user types 0”?', ['A for loop over range', 'A while loop with a sentinel', 'An if statement', 'No loop'], 1],
        ],
        test: [
          ['n = 5; total = 0; while n > 0: total += n; n -= 1 — what is total?', ['10', '15', '5', '0'], 1],
          ["How many times does while False: print('x') print?", ['0', '1', 'Forever', 'Error'], 0],
          ['A while loop can have an else block that runs when it ends without break.', true],
          ['count = 10; while count > 0: count -= 3 — what is count at the end?', ['0', '-2', '1', '-3'], 1, '10 → 7 → 4 → 1 → -2.'],
          ['What must change inside a while loop so that it ends?', ['Nothing', 'Something its condition depends on', 'The print statement', 'The indentation'], 1],
        ],
      },
      {
        title: 'Loop Control',
        subs: ['break', 'continue', 'pass', 'Loop else clause'],
        asg: [
          ['What does break do?', ['Skips to the next pass', 'Leaves the loop at once', 'Restarts the loop', 'Ends the program'], 1],
          ['What does continue do?', ['Leaves the loop', 'Skips the rest of this pass and goes to the next', 'Pauses the loop', 'Repeats the pass'], 1],
          ['pass does nothing — it holds a place where a statement is needed.', true],
          ['for i in range(5): if i == 3: break; print(i) — what prints?', ['0 1 2', '0 1 2 3', '3 4', '0 1 2 4'], 0],
        ],
        test: [
          ['for i in range(5): if i == 2: continue; print(i) — what prints?', ['0 1 3 4', '0 1 2', '2', '0 1 2 3 4'], 0],
          ['A loop’s else block runs after break.', false, 'else runs only when the loop ends without break.'],
          ['In nested loops, break leaves…', ['Both loops', 'Only the innermost loop', 'The outer loop', 'The function'], 1],
          ['Which statement fills an empty function body?', ['break', 'continue', 'pass', 'skip'], 2],
          ["for n in [3, 5, 7]: if n % 2 == 0: break — else: print('no even') — what prints?", ['no even', 'Nothing', '3', 'Error'], 0],
        ],
      },
    ],
  },
  {
    module: 'Data Structures',
    level: 'INTERMEDIATE',
    topics: [
      {
        title: 'Strings',
        subs: ['Indexing and slicing', 'String methods', 'String formatting', 'Immutability of strings'],
        asg: [
          ["s = 'python' — what is s[0]?", ["'p'", "'y'", "'n'", 'Error'], 0],
          ["What is 'python'[1:4]?", ["'pyt'", "'yth'", "'ytho'", "'tho'"], 1, 'The slice stops before index 4.'],
          ["What is 'Hello'.upper()?", ["'hello'", "'HELLO'", "'Hello'", 'Error'], 1],
          ["Strings are immutable: s[0] = 'P' raises an error.", true],
        ],
        test: [
          ["What is 'python'[-1]?", ["'p'", "'n'", "'o'", 'Error'], 1],
          ["What is len('data')?", ['3', '4', '5', 'Error'], 1],
          ["What does 'a,b,c'.split(',') give?", ["['a', 'b', 'c']", "'abc'", "('a', 'b', 'c')", "['a,b,c']"], 0],
          ["What is 'ab' * 3?", ["'ababab'", "'ab3'", 'Error', '6'], 0],
          ["'Py' in 'Python' is True.", true],
        ],
      },
      {
        title: 'Lists',
        subs: ['Creating and indexing lists', 'List methods', 'List comprehensions', 'Nested lists'],
        asg: [
          ['nums = [1, 2, 3]; nums.append(4) — what is nums?', ['[1, 2, 3, 4]', '[4, 1, 2, 3]', '[1, 2, 3]', 'Error'], 0],
          ['What is len([[1, 2], [3]])?', ['3', '2', '1', 'Error'], 1],
          ['What does [x * 2 for x in range(3)] give?', ['[0, 2, 4]', '[2, 4, 6]', '[0, 1, 2]', '[1, 2, 3]'], 0],
          ['Lists are mutable: their items can be changed in place.', true],
        ],
        test: [
          ['a = [5, 3, 8]; a.sort() — what is a?', ['[3, 5, 8]', '[8, 5, 3]', '[5, 3, 8]', 'None'], 0],
          ['What does [1, 2, 3].pop() return?', ['1', '3', '[1, 2]', 'None'], 1],
          ['m = [[1, 2], [3, 4]] — what is m[1][0]?', ['2', '3', '4', '1'], 1],
          ['What is [1, 2] + [3]?', ['[1, 2, 3]', '[4, 2]', '[[1, 2], 3]', 'Error'], 0],
          ['b = a copies the list, so changing b leaves a alone.', false, 'b = a makes both names point at the same list — use a.copy().'],
        ],
      },
      {
        title: 'Tuples',
        subs: ['Creating tuples', 'Packing and unpacking', 'Tuples vs lists'],
        asg: [
          ['Which makes a tuple with one item?', ['(5)', '(5,)', '[5]', 'tuple 5'], 1],
          ['Tuples are immutable.', true],
          ['x, y = (1, 2) — what is y?', ['1', '2', '(1, 2)', 'Error'], 1],
          ['What is (1, 2, 3)[1:]?', ['(2, 3)', '[2, 3]', '(1, 2)', '2'], 0],
        ],
        test: [
          ['What is len((1, (2, 3)))?', ['3', '2', '1', 'Error'], 1],
          ['Which can be a dictionary key?', ['[1, 2]', '(1, 2)', '{1, 2}', '{1: 2}'], 1, 'Keys must be immutable.'],
          ['What is (1, 2) + (3,)?', ['(1, 2, 3)', '(4, 2)', 'Error', '[1, 2, 3]'], 0],
          ['t = (1, 2); t.append(3) works.', false],
          ['What is (3, 1, 3).count(3)?', ['1', '2', '3', '0'], 1],
        ],
      },
      {
        title: 'Sets',
        subs: ['Creating sets', 'Set operations', 'Removing duplicates with sets'],
        asg: [
          ['What is len({1, 2, 2, 3})?', ['4', '3', '2', 'Error'], 1],
          ['What is {1, 2} | {2, 3}?', ['{1, 2, 3}', '{2}', '{1, 3}', '{1, 2, 2, 3}'], 0],
          ['What is {1, 2, 3} & {2, 3, 4}?', ['{2, 3}', '{1, 4}', '{1, 2, 3, 4}', 'set()'], 0],
          ['{} makes an empty set.', false, '{} is an empty dictionary — use set().'],
        ],
        test: [
          ['What is {1, 2, 3} - {2}?', ['{1, 3}', '{2}', '{1, 2, 3}', 'Error'], 0],
          ['Sets keep their items in the order they were added.', false],
          ['How many items does list(set([3, 3, 1])) have?', ['3', '2', '1', '0'], 1],
          ['How do you add 5 to the set s?', ['s.append(5)', 's.add(5)', 's.insert(5)', 's + 5'], 1],
          ['What does 3 in {1, 2, 3} give?', ['True', 'False', '3', 'Error'], 0],
        ],
      },
      {
        title: 'Dictionaries',
        subs: ['Creating and accessing dictionaries', 'Adding, updating and deleting keys', 'Looping over dictionaries', 'Dictionary methods'],
        asg: [
          ["d = {'a': 1} — what is d['a']?", ["'a'", '1', "{'a': 1}", 'Error'], 1],
          ["d = {}; d['x'] = 5 — what is d?", ["{'x': 5}", "{5: 'x'}", '{}', 'Error'], 0],
          ["What does {'a': 1}.get('b', 0) give?", ['None', '0', 'Error', "'b'"], 1],
          ['A dictionary’s keys are unique.', true],
        ],
        test: [
          ["What is len({'a': 1, 'b': 2})?", ['1', '2', '4', 'Error'], 1],
          ['for k, v in d.items() gives…', ['Keys only', 'Values only', 'Key–value pairs', 'Indexes'], 2],
          ["d = {'a': 1}; del d['a'] — what is d?", ['{}', "{'a': None}", 'Error', 'None'], 0],
          ["What does {'a': 1}['b'] raise?", ['Nothing — None', 'Nothing — 0', 'KeyError', 'ValueError'], 2],
          ["'a' in {'a': 1} checks the keys.", true],
        ],
      },
    ],
  },
  {
    module: 'Functions, Files and OOP',
    level: 'INTERMEDIATE',
    topics: [
      {
        title: 'Functions',
        subs: ['Defining and calling functions', 'Parameters and arguments', 'Return values', 'Default and keyword arguments', '*args and **kwargs'],
        asg: [
          ['Which keyword defines a function?', ['func', 'def', 'function', 'lambda'], 1],
          ['def add(a, b): return a + b — what is add(2, 3)?', ['5', '23', 'None', 'Error'], 0],
          ['A function with no return statement gives back…', ['0', "''", 'None', 'Error'], 2],
          ["def greet(name='there') gives name a default value.", true],
        ],
        test: [
          ['def f(*args): return len(args) — what is f(1, 2, 3)?', ['1', '3', '6', 'Error'], 1],
          ['def p(a, b=2): return a * b — what is p(3)?', ['3', '5', '6', 'Error'], 2],
          ['Which call uses a keyword argument?', ['f(1, 2)', 'f(x=1)', 'f(*[1])', 'f()'], 1],
          ['A function can return more than one value, as a tuple.', true],
          ['**kwargs collects extra keyword arguments as a…', ['list', 'tuple', 'dict', 'set'], 2],
        ],
      },
      {
        title: 'Scope and Recursion',
        subs: ['Local and global scope', 'The global keyword', 'Recursion and base cases'],
        asg: [
          ['A variable made inside a function is…', ['Global', 'Local to that function', 'Shared by every function', 'A constant'], 1],
          ['A recursive function needs a base case to stop.', true],
          ['def f(n): return 1 if n == 0 else n * f(n - 1) — what is f(4)?', ['4', '10', '24', 'Error'], 2],
          ['Which keyword lets a function change a module-level variable?', ['nonlocal', 'global', 'static', 'extern'], 1],
        ],
        test: [
          ['x = 5; def f(): x = 1 — after f(), what does print(x) show?', ['1', '5', 'Error', 'None'], 1, 'x inside f is a new local variable.'],
          ['Recursion without a base case ends in…', ['SyntaxError', 'RecursionError', 'TypeError', 'No error'], 1],
          ['def s(n): return 0 if n == 0 else n + s(n - 1) — what is s(3)?', ['3', '6', '5', 'Error'], 1],
          ['Each recursive call has its own local variables.', true],
          ['In what order does Python look names up?', ['Global, then local', 'Local, Enclosing, Global, Built-in', 'Built-in first', 'No fixed order'], 1],
        ],
      },
      {
        title: 'Lambda and Built-in Functions',
        subs: ['Lambda expressions', 'map() and filter()', 'sorted() with a key', 'Useful built-ins'],
        asg: [
          ['What is (lambda x: x + 1)(2)?', ['2', '3', 'x + 1', 'Error'], 1],
          ['What does list(map(str, [1, 2])) give?', ["['1', '2']", '[1, 2]', "'12'", 'Error'], 0],
          ['What does list(filter(lambda n: n > 1, [0, 1, 2, 3])) give?', ['[2, 3]', '[0, 1]', '[1, 2, 3]', '[]'], 0],
          ['sum([1, 2, 3]) gives 6.', true],
        ],
        test: [
          ['What is max([4, 9, 2])?', ['4', '9', '2', '15'], 1],
          ["What does sorted(['bb', 'a', 'ccc'], key=len) give?", ["['a', 'bb', 'ccc']", "['ccc', 'bb', 'a']", "['a', 'ccc', 'bb']", 'Error'], 0],
          ['What is abs(-7)?', ['-7', '7', '0', 'Error'], 1],
          ['A lambda holds a single expression.', true],
          ["What does any([0, '', 5]) give?", ['True', 'False', '5', 'Error'], 0],
        ],
      },
      {
        title: 'Modules and Packages',
        subs: ['Importing modules', 'from … import', 'Standard library modules', 'Creating your own module'],
        asg: [
          ['How do you use sqrt from the math module?', ['import math, then math.sqrt(9)', 'include math', 'using math', 'math.import(sqrt)'], 0],
          ['from math import pi; print(pi) shows about…', ['3.14159', '2.718', '1.414', 'Error'], 0],
          ['Any .py file can be imported as a module.', true],
          ['Which module gives random numbers?', ['math', 'random', 'os', 'sys'], 1],
        ],
        test: [
          ['After import math as m, how do you call floor?', ['math.floor', 'm.floor', 'floor', 'm->floor'], 1],
          ['Which module works with dates?', ['datetime', 'time_date', 'calendar_x', 'dates'], 0],
          ["Code under if __name__ == '__main__': runs when the file is imported.", false, 'It runs only when the file is run directly.'],
          ['A folder of modules (with __init__.py) is a…', ['library', 'package', 'class', 'script'], 1],
          ['random.randint(1, 3) can return…', ['1, 2 or 3', 'Only 1 or 2', '0 to 3', 'A float'], 0],
        ],
      },
      {
        title: 'File Handling',
        subs: ['Opening and closing files', 'Reading files', 'Writing and appending', 'The with statement'],
        asg: [
          ['Which mode opens a file to write, emptying it first?', ["'r'", "'w'", "'a'", "'x'"], 1],
          ['Which mode adds to the end of a file?', ["'r'", "'w'", "'a'", "'b'"], 2],
          ['with open(...) as f closes the file for you.', true],
          ['What does f.read() return?', ['A list of lines', 'The whole file as one string', 'One character', 'None'], 1],
        ],
        test: [
          ['What does f.readlines() return?', ['A string', 'A list of lines', 'An int', 'None'], 1],
          ["Opening a missing file with 'r' raises…", ['FileNotFoundError', 'KeyError', 'ValueError', 'Nothing'], 0],
          ["Which writes 'hi' to the open file f?", ["f.print('hi')", "f.write('hi')", "write(f, 'hi')", "f << 'hi'"], 1],
          ["open()'s default mode is 'r' (read text).", true],
          ['for line in f: … goes through the file…', ['Character by character', 'Line by line', 'Word by word', 'Not allowed'], 1],
        ],
      },
      {
        title: 'Exception Handling',
        subs: ['try and except', 'Handling specific exceptions', 'else and finally', 'Raising exceptions'],
        asg: [
          ["int('abc') raises…", ['TypeError', 'ValueError', 'NameError', 'KeyError'], 1],
          ['Which block runs whether or not an error happened?', ['except', 'else', 'finally', 'raise'], 2],
          ['An except block runs only when the try block raises a matching error.', true],
          ['10 / 0 raises…', ['ZeroDivisionError', 'ValueError', 'MathError', 'Nothing — it gives inf'], 0],
        ],
        test: [
          ['Which keyword raises an exception yourself?', ['throw', 'raise', 'error', 'except'], 1],
          ['A try’s else block runs when…', ['An error happened', 'No error happened', 'Always', 'Never'], 1],
          ['Using a name that was never defined raises…', ['NameError', 'ValueError', 'TypeError', 'KeyError'], 0],
          ['One try can have several except blocks.', true],
          ["'2' + 2 raises…", ['ValueError', 'TypeError', 'SyntaxError', 'No error'], 1],
        ],
      },
      {
        title: 'Classes and Objects',
        subs: ['Classes and objects', 'The __init__ method', 'Instance attributes and methods', 'Inheritance'],
        asg: [
          ['Which keyword defines a class?', ['def', 'class', 'object', 'struct'], 1],
          ['__init__ runs…', ['When the class is defined', 'When an object is created', 'When the program ends', 'Never'], 1],
          ['self is the object the method was called on.', true],
          ['class Dog(Animal): means Dog…', ['Contains an Animal', 'Inherits from Animal', 'Is unrelated to Animal', 'Replaces Animal'], 1],
        ],
        test: [
          ['class P: def __init__(self, n): self.n = n — what is P(4).n?', ['4', 'n', 'None', 'Error'], 0],
          ['How do you call the speak method of the object d?', ['d.speak()', 'speak(d) only', 'd->speak()', 'd::speak()'], 0],
          ['A child class can override a method of its parent.', true],
          ['super().__init__() calls…', ['The child’s own __init__', 'The parent’s __init__', 'A static method', 'Nothing'], 1],
          ['Each object made from a class has…', ['Shared instance attributes', 'Its own instance attributes', 'No attributes', 'Only methods'], 1],
        ],
      },
    ],
  },
];

/** Where what's kept goes: an old item's title → the new item's title. */
const MOVE_PAGES: Record<string, string> = {
  Topic: 'Python Basics and Execution Environment',
  'Hello, Python': 'First Python Program (Hello World)',
  'Variables and data types': 'Variables and Dynamic Typing',
  'If, elif and else': 'Conditional Statements',
  'Loops: for and while': 'For Loop',
  Functions: 'Functions',
  'Lists and dictionaries': 'Lists',
};
const MOVE_ACTIVITIES: Record<string, string> = {
  EX101: 'Foundations',
  EX102: 'Foundations',
  EX103: 'Foundations',
  EX104: 'Conditional Statements',
  EX105: 'Conditional Statements',
  EX106: 'Conditional Statements',
};

const step = (msg: string) => console.log(`• ${msg}`);
const days = (n: number) => new Date(clock.nowMs() + n * 86_400_000).toISOString();
const LETTERS = 'abcd';
const question = (q: Q) =>
  typeof q[1] === 'boolean'
    ? content.questionInput.parse({ type: 'TRUE_FALSE', prompt: q[0], answer: q[1] ? 'T' : 'F', marks: 1, explanation: q[2] ?? null })
    : content.questionInput.parse({ type: 'SINGLE', prompt: q[0], options: (q[1] as string[]).map((text, i) => ({ id: LETTERS[i]!, text })), answer: LETTERS[q[2] as number], marks: 1, explanation: (q as Mcq)[3] ?? null });

async function ctxFor(email: string): Promise<Ctx> {
  const u = await prisma.user.findFirstOrThrow({
    where: { email },
    select: { id: true, name: true, email: true, collegeId: true, isPlatformAdmin: true, platformTitle: true, kind: true, departmentId: true, degreeId: true, sectionId: true, batchId: true, designation: true },
  });
  const access = await loadAccess(u.collegeId!, u);
  return { userId: u.id, user: u, collegeId: u.collegeId!, isPlatformAdmin: false, access, ip: '127.0.0.1', userAgent: 'python-foundation-outline' } as Ctx;
}

async function main() {
  await loadModules();
  const course = await prisma.lmsCourse.findUniqueOrThrow({ where: { id: COURSE }, select: { id: true, code: true, collegeId: true } });
  if (await prisma.lmsOutlineNode.count({ where: { courseId: COURSE, level: 1, title: 'Foundations' } })) return step(`${course.code} already has the Foundations module — nothing changed`);
  const admin = await ctxFor(ACTOR);
  if (admin.collegeId !== course.collegeId) throw new Error(`${ACTOR} isn't in this course's college`);

  // ── 1. The outline: levels, the new items, what's kept moved onto them, the old items gone — all or nothing ──
  const oldNodes = await prisma.lmsOutlineNode.findMany({ where: { courseId: COURSE }, select: { id: true, title: true } });
  const topicIds = new Map<string, string>();
  await prisma.$transaction(
    async (tx) => {
      await tx.lmsCourse.update({ where: { id: COURSE }, data: { levelNames: ['Module', 'Topic', 'Subtopic'] } });
      const byTitle = new Map<string, string>();
      for (const [mi, m] of OUTLINE.entries()) {
        const mod = await tx.lmsOutlineNode.create({ data: { collegeId: course.collegeId, courseId: COURSE, parentId: null, level: 1, title: m.module, sortOrder: 100 + mi } });
        byTitle.set(m.module, mod.id);
        for (const [ti, t] of m.topics.entries()) {
          const top = await tx.lmsOutlineNode.create({ data: { collegeId: course.collegeId, courseId: COURSE, parentId: mod.id, level: 2, title: t.title, sortOrder: ti, skills: ['python'] } });
          byTitle.set(t.title, top.id);
          topicIds.set(t.title, top.id);
          await tx.lmsOutlineNode.createMany({ data: t.subs.map((title, si) => ({ collegeId: course.collegeId, courseId: COURSE, parentId: top.id, level: 3, title, sortOrder: si, skills: ['python'] })) });
          for (const s of await tx.lmsOutlineNode.findMany({ where: { parentId: top.id }, select: { id: true, title: true } })) byTitle.set(s.title, s.id);
        }
      }
      const to = (title: string) => {
        const id = byTitle.get(title);
        if (!id) throw new Error(`No new outline item “${title}”`);
        return id;
      };
      // Tab pages and resources of the old items — onto the matching new ones.
      for (const o of oldNodes) {
        const target = MOVE_PAGES[o.title];
        if (!target) continue;
        await tx.lmsTabPage.updateMany({ where: { courseId: COURSE, nodeId: o.id }, data: { nodeId: to(target) } });
        await tx.lmsResource.updateMany({ where: { courseId: COURSE, nodeId: o.id }, data: { nodeId: to(target) } });
        await tx.lmsResourceFolder.updateMany({ where: { courseId: COURSE, nodeId: o.id }, data: { nodeId: to(target) } });
      }
      // The activities that were there — with their hand-ins.
      for (const [code, target] of Object.entries(MOVE_ACTIVITIES)) await tx.lmsActivity.updateMany({ where: { courseId: COURSE, code }, data: { nodeId: to(target) } });
      // Anything else still on an old item stays in the course, unattached; then the old items go.
      const left = await tx.lmsTabPage.count({ where: { nodeId: { in: oldNodes.map((o) => o.id) } } });
      if (left) throw new Error(`${left} tab pages are still on old outline items`);
      await tx.lmsOutlineNode.deleteMany({ where: { courseId: COURSE, id: { in: oldNodes.map((o) => o.id) } } });
      // The new modules in order from the top.
      for (const [mi, m] of OUTLINE.entries()) await tx.lmsOutlineNode.update({ where: { id: to(m.module) }, data: { sortOrder: mi } });
    },
    { timeout: 120_000, maxWait: 30_000 },
  );
  step(`Outline rebuilt: ${OUTLINE.length} modules, ${topicIds.size} topics; old items removed, their pages, PPT and EX101–EX106 kept`);

  // ── 2. Each topic: an assignment (practice questions) and an assessment (topic test) ──
  const quiet = { students: false, graders: false, gradersLate: false };
  let made = 0;
  for (const m of OUTLINE) {
    for (const t of m.topics) {
      const nodeId = topicIds.get(t.title)!;
      const asg = await content.addActivity(
        admin,
        COURSE,
        content.activityInput.parse({
          phase: 'WE_DO',
          kind: 'ASSIGNMENT',
          content: 'QUIZ',
          element: 'Assignment',
          title: `${t.title} — practice questions`,
          instructions: `Answer each question on ${t.title.toLowerCase()}. You can change your answers until it’s marked.`,
          nodeId,
          level: m.level,
          graded: true,
          totalMarks: t.asg.length,
          opensAt: days(0),
          dueAt: days(30),
          allowLate: true,
          answerText: false,
          answerFile: false,
          plan: { quiz: { scoring: 'EQUAL', strategy: 'GENERAL', questions: t.asg.length, evaluation: 'MANUAL' }, flow: 'FREE', allRequired: false },
          notify: quiet,
          grading: { pass: Math.ceil(t.asg.length / 2), bands: [] },
        }),
      );
      for (const q of t.asg) await content.addQuestion(admin, asg.id, question(q));
      const test = await content.addActivity(
        admin,
        COURSE,
        content.activityInput.parse({
          phase: 'YOU_DO',
          kind: 'ASSESSMENT',
          content: 'QUIZ',
          element: 'Assessment',
          testType: 'FINAL',
          title: `${t.title} — topic test`,
          instructions: `${t.test.length} questions, 1 mark each. You have 15 minutes and one try; it’s handed in when the time is up.`,
          nodeId,
          level: m.level,
          graded: true,
          totalMarks: t.test.length,
          opensAt: days(0),
          dueAt: days(45),
          allowLate: false,
          attempts: 1,
          timeLimit: 15,
          plan: { quiz: { scoring: 'EQUAL', strategy: 'GENERAL', questions: t.test.length, evaluation: 'MANUAL' }, flow: 'FREE', allRequired: false },
          notify: quiet,
          grading: { pass: 2, bands: [] },
          security: { tabSwitch: true, tabLimit: 3, copyPaste: true, leaveWarning: true, autoSubmit: true, warnAt: 2 },
        }),
      );
      for (const q of t.test) await content.addQuestion(admin, test.id, question(q));
      for (const id of [asg.id, test.id]) await content.setActivityStatus(admin, id, 'PUBLISHED');
      made += 2;
      step(`${t.title}: ${asg.code} (assignment, ${t.asg.length} questions) · ${test.code} (assessment, ${t.test.length} questions)`);
    }
  }
  step(`${course.code}: ${made} activities added and published`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
