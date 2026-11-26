/**
 * Seeds LMS → Question bank with a starter set: 30 MCQ and 30 programming questions.
 *
 * Where they're filed is spread across the three scopes the bank has — some General (the whole college), some under a
 * degree, some under one department — so every filter on the page has something to show. The programming ones are
 * spread across C, C++, Python and Java.
 *
 * Every question goes through the server's own `bankInput` and `questionData` (modules/lms/bank.ts, questions.ts), so
 * what lands in the table is exactly what the form would have written and nothing here can store a shape the app can't
 * read back. Run it again and it only adds what's missing: a question already in the bank with the same type and the
 * same words is skipped (bank.ts promptKey), so it's safe to re-run after editing this file.
 *
 *   npm run demo:question-bank -w server            # the college with the most LMS courses
 *   npm run demo:question-bank -w server -- "RVS"   # a college by name (part of it is enough)
 */
import { PrismaClient, type Prisma } from '@prisma/client';
import { bankInput, groupOf, promptKey } from '../src/modules/lms/bank.js';
import { questionData } from '../src/modules/lms/questions.js';

const prisma = new PrismaClient();

// ───────────── How a question is written here ─────────────

/** Where a question applies: the whole college, a degree (by its short name), or one department (by its code). */
type Place = 'GENERAL' | { degree: string } | { degree: string; dept: string };

type Meta = {
  place: Place;
  category: string;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  marks?: number;
  explanation?: string;
  problemType?: string;
  tags?: string[];
  time?: string;
  space?: string;
};

/** What this file builds for each question, before the server's own rules are applied to it. */
type Draft = Meta & { type: string; prompt: string; options?: Array<{ id: string; text: string }>; answer?: string | string[] | null; config?: Record<string, unknown> | null };

const ids = 'abcdefghijkl'.split('');
const choices = (texts: string[]) => texts.map((text, i) => ({ id: ids[i]!, text }));

/** One right choice. `right` is the 0-based choice. */
const single = (prompt: string, texts: string[], right: number, m: Meta): Draft => ({ ...m, type: 'SINGLE', prompt: `<p>${prompt}</p>`, options: choices(texts), answer: ids[right]! });
/** The same, picked from a dropdown rather than a list. */
const dropdown = (prompt: string, texts: string[], right: number, m: Meta): Draft => ({ ...m, type: 'DROPDOWN', prompt: `<p>${prompt}</p>`, options: choices(texts), answer: ids[right]! });
/** Several right choices. */
const multi = (prompt: string, texts: string[], right: number[], m: Meta): Draft => ({ ...m, type: 'MULTIPLE', prompt: `<p>${prompt}</p>`, options: choices(texts), answer: right.map((i) => ids[i]!) });
const trueFalse = (prompt: string, answer: boolean, m: Meta): Draft => ({ ...m, type: 'TRUE_FALSE', prompt: `<p>${prompt}</p>`, answer: answer ? 'T' : 'F' });
/** A word or a line, marked against the answers accepted (any case). */
const short = (prompt: string, accepted: string[], m: Meta): Draft => ({ ...m, type: 'SHORT', prompt: `<p>${prompt}</p>`, answer: accepted });
const numeric = (prompt: string, value: number, tolerance: number, m: Meta): Draft => ({ ...m, type: 'NUMERIC', prompt: `<p>${prompt}</p>`, answer: String(value), config: { tolerance } });
const matching = (prompt: string, pairs: Array<[string, string]>, m: Meta): Draft => ({
  ...m,
  type: 'MATCHING',
  prompt: `<p>${prompt}</p>`,
  config: { pairs: pairs.map(([left, right], i) => ({ id: ids[i]!, left, right })) },
});
/** The items in their right order — students get them shuffled. */
const ordering = (prompt: string, items: string[], m: Meta): Draft => ({ ...m, type: 'ORDERING', prompt: `<p>${prompt}</p>`, options: choices(items) });
const essay = (prompt: string, modelAnswer: string, m: Meta): Draft => ({ ...m, type: 'LONG', prompt: `<p>${prompt}</p>`, config: { modelAnswer } });

type Lang = 'c' | 'cpp' | 'java' | 'python';
const STARTER: Record<Lang, string> = {
  c: '#include <stdio.h>\n\nint main(void) {\n    /* read the input, print the answer */\n    return 0;\n}\n',
  cpp: '#include <iostream>\nusing namespace std;\n\nint main() {\n    // read the input, print the answer\n    return 0;\n}\n',
  java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // read the input, print the answer\n    }\n}\n',
  python: '# read the input, print the answer\n',
};

/**
 * A programming question. The first test case is the sample students see; the rest run hidden. `solution` is the
 * teacher's — never shown to students, and what Run tests checks the cases against.
 */
const code = (
  title: string,
  statement: string,
  language: Lang,
  p: { solution: string; tests: Array<[string, string]>; constraints?: string[]; hints?: string[] },
  m: Meta,
): Draft => ({
  ...m,
  type: 'CODE',
  prompt: `<p>${statement}</p>`,
  config: {
    language,
    title,
    starter: STARTER[language],
    solution: p.solution,
    tests: p.tests.map(([input, output], i) => ({ input, output, sample: i === 0, hidden: i > 0, note: '' })),
    constraints: p.constraints ?? [],
    hints: (p.hints ?? []).map((text) => ({ text, show: true })),
    sampleInput: p.tests[0]?.[0] ?? '',
    sampleOutput: p.tests[0]?.[1] ?? '',
    link: '',
  },
});

// ───────────── 30 MCQ ─────────────

const PROG = 'Programming fundamentals';
const DSA = 'Data structures & algorithms';

const MCQ: Draft[] = [
  // ── General: the whole college ──
  single('What is the time complexity of binary search on a sorted array of n elements?', ['O(n)', 'O(log n)', 'O(n log n)', 'O(1)'], 1, {
    place: 'GENERAL',
    category: DSA,
    difficulty: 'EASY',
    explanation: 'Each comparison halves the range that is left, so the number of steps grows with log₂ n.',
    tags: ['complexity', 'searching'],
  }),
  single('Which data structure works first-in, first-out?', ['Stack', 'Queue', 'Tree', 'Graph'], 1, { place: 'GENERAL', category: DSA, difficulty: 'EASY', tags: ['queue'] }),
  multi('Which of these are linear data structures?', ['Array', 'Stack', 'Binary tree', 'Queue', 'Graph'], [0, 1, 3], {
    place: 'GENERAL',
    category: DSA,
    difficulty: 'EASY',
    explanation: 'A linear structure holds its elements in one sequence. Trees and graphs branch, so they are non-linear.',
    tags: ['data structures'],
  }),
  trueFalse('A stack removes the element that was added most recently.', true, { place: 'GENERAL', category: DSA, difficulty: 'EASY', explanation: 'That is what last-in, first-out means.', tags: ['stack'] }),
  short('What does SQL stand for?', ['Structured Query Language', 'structured query language'], { place: 'GENERAL', category: 'Databases', difficulty: 'EASY', tags: ['sql'] }),
  numeric('How many bits are there in one byte?', 8, 0, { place: 'GENERAL', category: 'Computer fundamentals', difficulty: 'EASY', tags: ['bits'] }),
  dropdown('Which C keyword declares a value that cannot be changed after it is set?', ['static', 'const', 'volatile', 'register'], 1, { place: 'GENERAL', category: PROG, difficulty: 'EASY', tags: ['c', 'keywords'] }),
  matching(
    'Match each algorithm to its average time complexity.',
    [
      ['Binary search', 'O(log n)'],
      ['Linear search', 'O(n)'],
      ['Merge sort', 'O(n log n)'],
      ['Bubble sort', 'O(n²)'],
    ],
    { place: 'GENERAL', category: DSA, difficulty: 'MEDIUM', marks: 4, tags: ['complexity', 'sorting'] },
  ),
  ordering('Put the phases of the software development life cycle in the order they are carried out.', ['Requirement analysis', 'Design', 'Implementation', 'Testing', 'Deployment', 'Maintenance'], {
    place: 'GENERAL',
    category: 'Software engineering',
    difficulty: 'MEDIUM',
    marks: 3,
    tags: ['sdlc'],
  }),
  single('Which of these is non-volatile memory — it keeps its contents when the power is off?', ['RAM', 'ROM', 'Cache', 'Register'], 1, {
    place: 'GENERAL',
    category: 'Computer fundamentals',
    difficulty: 'EASY',
    tags: ['memory'],
  }),

  // ── B.E. ──
  single('Ohm’s law states that the voltage across a resistor equals', ['I + R', 'I × R', 'I ÷ R', 'R ÷ I'], 1, { place: { degree: 'B.E.' }, category: 'Basic electrical engineering', difficulty: 'EASY', tags: ['ohms law'] }),
  trueFalse('First-angle projection is the convention followed in Indian engineering drawing practice.', true, { place: { degree: 'B.E.' }, category: 'Engineering graphics', difficulty: 'EASY', tags: ['projection'] }),
  numeric('Take the acceleration due to gravity at the earth’s surface, in m/s². Give it to two decimal places.', 9.81, 0.05, {
    place: { degree: 'B.E.' },
    category: 'Engineering physics',
    difficulty: 'EASY',
    explanation: 'The standard value is 9.80665 m/s², normally rounded to 9.81.',
    tags: ['gravity'],
  }),
  short('What is the SI unit of force?', ['newton', 'newtons', 'N'], { place: { degree: 'B.E.' }, category: 'Engineering physics', difficulty: 'EASY', tags: ['si units'] }),
  single('Which theorem replaces a linear network with one voltage source in series with one resistance?', ['Norton’s theorem', 'Thevenin’s theorem', 'Superposition theorem', 'Maximum power transfer theorem'], 1, {
    place: { degree: 'B.E.' },
    category: 'Circuit theory',
    difficulty: 'MEDIUM',
    explanation: 'Norton’s theorem gives the current-source equivalent; Thevenin’s gives the voltage-source one.',
    tags: ['network theorems'],
  }),

  // ── MCA ──
  single('A relation is in which normal form once every non-key attribute depends on the whole primary key?', ['1NF', '2NF', '3NF', 'BCNF'], 1, {
    place: { degree: 'MCA' },
    category: 'Databases',
    difficulty: 'MEDIUM',
    explanation: '2NF removes partial dependency — a non-key attribute depending on only part of a composite key.',
    tags: ['normalization'],
  }),
  multi('Which of these are NoSQL databases?', ['MongoDB', 'MySQL', 'Cassandra', 'Redis', 'PostgreSQL'], [0, 2, 3], { place: { degree: 'MCA' }, category: 'Databases', difficulty: 'MEDIUM', tags: ['nosql'] }),
  short('In the ACID properties of a transaction, what does the “I” stand for?', ['isolation'], { place: { degree: 'MCA' }, category: 'Databases', difficulty: 'EASY', tags: ['acid', 'transactions'] }),
  trueFalse('HTTP is a stateless protocol — the server keeps nothing about a request once it has answered it.', true, { place: { degree: 'MCA' }, category: 'Computer networks', difficulty: 'EASY', tags: ['http'] }),

  // ── CSE ──
  single('Which CPU scheduling algorithm can leave a low-priority process waiting indefinitely?', ['First come first served', 'Round robin', 'Priority scheduling', 'Shortest job first (non-preemptive)'], 2, {
    place: { degree: 'B.E.', dept: 'CSE' },
    category: 'Operating systems',
    difficulty: 'MEDIUM',
    explanation: 'Higher-priority processes keep arriving and jumping the queue — starvation. Ageing is the usual remedy.',
    tags: ['scheduling', 'starvation'],
  }),
  multi('Which of these are principles of object-oriented programming?', ['Encapsulation', 'Inheritance', 'Compilation', 'Polymorphism', 'Abstraction'], [0, 1, 3, 4], {
    place: { degree: 'B.E.', dept: 'CSE' },
    category: 'Object-oriented programming',
    difficulty: 'EASY',
    marks: 4,
    tags: ['oop'],
  }),
  essay(
    'Explain the difference between a process and a thread, and say when you would choose threads over separate processes.',
    'A process is a program in execution with its own address space, file descriptors and other resources; a thread runs inside a process and shares that address space with the process’s other threads, keeping only its own stack, registers and program counter. Creating and switching between threads is therefore cheaper, and threads communicate through shared memory rather than inter-process communication. Threads suit work that is concurrent but closely coupled, such as handling many requests over one shared cache. Separate processes are the better choice where isolation matters — a crash or a memory fault must not take the rest down — or where the parts are written independently. A good answer should also mention that sharing memory is what makes threads prone to race conditions, so access needs locks or other synchronisation.',
    { place: { degree: 'B.E.', dept: 'CSE' }, category: 'Operating systems', difficulty: 'HARD', marks: 10, tags: ['process', 'thread', 'concurrency'] },
  ),

  // ── ECE ──
  single('How many flip-flops are needed to build a mod-8 counter?', ['2', '3', '4', '8'], 1, {
    place: { degree: 'B.E.', dept: 'ECE' },
    category: 'Digital electronics',
    difficulty: 'EASY',
    explanation: 'Eight states need ⌈log₂ 8⌉ = 3 flip-flops.',
    tags: ['counters', 'flip-flops'],
  }),
  numeric('A signal has a highest frequency of 4 kHz. What is the minimum sampling rate, in kHz, that avoids aliasing?', 8, 0, {
    place: { degree: 'B.E.', dept: 'ECE' },
    category: 'Signals & systems',
    difficulty: 'MEDIUM',
    explanation: 'The Nyquist rate is twice the highest frequency.',
    tags: ['nyquist', 'sampling'],
  }),

  // ── EEE ──
  single('A transformer transfers energy between its windings by', ['self induction', 'mutual induction', 'conduction', 'electrostatic attraction'], 1, {
    place: { degree: 'B.E.', dept: 'EEE' },
    category: 'Electrical machines',
    difficulty: 'EASY',
    tags: ['transformer'],
  }),
  trueFalse('A three-phase synchronous motor starts on its own when supply is switched on.', false, {
    place: { degree: 'B.E.', dept: 'EEE' },
    category: 'Electrical machines',
    difficulty: 'MEDIUM',
    explanation: 'It is not self-starting: the rotor has to be brought near synchronous speed first, usually by damper windings acting as an induction motor.',
    tags: ['synchronous motor'],
  }),

  // ── MECH ──
  single('What is the SI unit of thermal conductivity?', ['W/m·K', 'J/kg·K', 'W/m²·K', 'N·m'], 0, { place: { degree: 'B.E.', dept: 'MECH' }, category: 'Heat transfer', difficulty: 'MEDIUM', tags: ['conduction', 'si units'] }),
  short('Which law of thermodynamics states that energy can be neither created nor destroyed?', ['first law', 'first law of thermodynamics', 'first'], {
    place: { degree: 'B.E.', dept: 'MECH' },
    category: 'Thermodynamics',
    difficulty: 'EASY',
    tags: ['thermodynamics'],
  }),

  // ── CIVIL ──
  single('What is the nominal size of a modular brick used in India, in millimetres?', ['200 × 100 × 100', '190 × 90 × 90', '230 × 110 × 75', '180 × 80 × 80'], 1, {
    place: { degree: 'B.E.', dept: 'CIVIL' },
    category: 'Building materials',
    difficulty: 'MEDIUM',
    explanation: 'A modular brick is 190 × 90 × 90 mm; with 10 mm mortar joints it works out to the nominal 200 × 100 × 100 module.',
    tags: ['bricks', 'masonry'],
  }),
  numeric('What is the characteristic compressive strength of M20 concrete, in N/mm², at 28 days?', 20, 0, {
    place: { degree: 'B.E.', dept: 'CIVIL' },
    category: 'Concrete technology',
    difficulty: 'EASY',
    explanation: 'The number in the grade is the characteristic strength of a 150 mm cube at 28 days.',
    tags: ['concrete', 'grades'],
  }),
];

// ───────────── 30 programming ─────────────

const PROGRAMS: Draft[] = [
  // ── General: the whole college ──
  code(
    'Reverse a string',
    'Read one line and print it reversed.',
    'python',
    { solution: 'print(input().rstrip("\\n")[::-1])', tests: [['hello', 'olleh'], ['abc', 'cba'], ['kalvi', 'ivlak']], constraints: ['The line has 1 to 100 characters'], hints: ['A negative step slices a string backwards.'] },
    { place: 'GENERAL', category: PROG, difficulty: 'EASY', problemType: 'Strings', tags: ['strings'], time: 'O(n)', space: 'O(n)' },
  ),
  code(
    'Sum of two numbers',
    'Read two integers on one line, separated by a space, and print their sum.',
    'c',
    { solution: '#include <stdio.h>\n\nint main(void) {\n    int a, b;\n    scanf("%d %d", &a, &b);\n    printf("%d\\n", a + b);\n    return 0;\n}\n', tests: [['3 4', '7'], ['-5 5', '0'], ['120 880', '1000']], constraints: ['-10^9 ≤ a, b ≤ 10^9'] },
    { place: 'GENERAL', category: PROG, difficulty: 'EASY', problemType: 'Mathematics', tags: ['input', 'arithmetic'], time: 'O(1)', space: 'O(1)' },
  ),
  code(
    'Even or odd',
    'Read an integer and print Even when it is divisible by 2, otherwise Odd.',
    'java',
    {
      solution: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        int n = sc.nextInt();\n        System.out.println(n % 2 == 0 ? "Even" : "Odd");\n    }\n}\n',
      tests: [['4', 'Even'], ['7', 'Odd'], ['0', 'Even'], ['-3', 'Odd']],
      hints: ['A negative odd number leaves a remainder of -1, so compare with 0 rather than 1.'],
    },
    { place: 'GENERAL', category: PROG, difficulty: 'EASY', problemType: 'Mathematics', tags: ['conditionals'], time: 'O(1)', space: 'O(1)' },
  ),
  code(
    'Largest of three numbers',
    'Read three integers on one line and print the largest.',
    'cpp',
    { solution: '#include <iostream>\n#include <algorithm>\nusing namespace std;\n\nint main() {\n    int a, b, c;\n    cin >> a >> b >> c;\n    cout << max(a, max(b, c)) << endl;\n    return 0;\n}\n', tests: [['3 9 5', '9'], ['10 2 10', '10'], ['-4 -9 -1', '-1']] },
    { place: 'GENERAL', category: PROG, difficulty: 'EASY', problemType: 'Mathematics', tags: ['comparison'], time: 'O(1)', space: 'O(1)' },
  ),
  code(
    'Count the vowels',
    'Read one line and print how many vowels it has. Count both upper and lower case.',
    'python',
    { solution: 'print(sum(1 for ch in input() if ch.lower() in "aeiou"))', tests: [['Programming', '3'], ['AEIOU', '5'], ['xyz', '0']], hints: ['Fold the case before comparing, so A and a both count.'] },
    { place: 'GENERAL', category: PROG, difficulty: 'EASY', problemType: 'Strings', tags: ['strings', 'counting'], time: 'O(n)', space: 'O(1)' },
  ),
  code(
    'Factorial',
    'Read a non-negative integer n and print n!.',
    'c',
    {
      solution: '#include <stdio.h>\n\nint main(void) {\n    int n;\n    scanf("%d", &n);\n    unsigned long long f = 1;\n    for (int i = 2; i <= n; i++) f *= i;\n    printf("%llu\\n", f);\n    return 0;\n}\n',
      tests: [['5', '120'], ['0', '1'], ['10', '3628800'], ['1', '1']],
      constraints: ['0 ≤ n ≤ 20'],
      hints: ['0! is 1 — the loop simply does not run.', 'n! overflows a 32-bit int past 12, so use a 64-bit type.'],
    },
    { place: 'GENERAL', category: PROG, difficulty: 'EASY', problemType: 'Recursion', tags: ['loops', 'factorial'], time: 'O(n)', space: 'O(1)' },
  ),
  code(
    'Fibonacci series',
    'Read n and print the first n Fibonacci numbers on one line, separated by single spaces. The series starts 0 1.',
    'java',
    {
      solution:
        'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        int n = sc.nextInt();\n        StringBuilder sb = new StringBuilder();\n        long a = 0, b = 1;\n        for (int i = 0; i < n; i++) {\n            if (i > 0) sb.append(\' \');\n            sb.append(a);\n            long t = a + b;\n            a = b;\n            b = t;\n        }\n        System.out.println(sb.toString());\n    }\n}\n',
      tests: [['5', '0 1 1 2 3'], ['1', '0'], ['8', '0 1 1 2 3 5 8 13']],
      constraints: ['1 ≤ n ≤ 50'],
    },
    { place: 'GENERAL', category: PROG, difficulty: 'MEDIUM', problemType: 'Dynamic programming', tags: ['fibonacci', 'loops'], time: 'O(n)', space: 'O(1)' },
  ),
  code(
    'Palindrome check',
    'Read one word and print Yes when it reads the same backwards, otherwise No.',
    'cpp',
    {
      solution:
        '#include <iostream>\n#include <string>\n#include <algorithm>\nusing namespace std;\n\nint main() {\n    string s;\n    cin >> s;\n    string r = s;\n    reverse(r.begin(), r.end());\n    cout << (r == s ? "Yes" : "No") << endl;\n    return 0;\n}\n',
      tests: [['madam', 'Yes'], ['hello', 'No'], ['a', 'Yes'], ['abba', 'Yes']],
    },
    { place: 'GENERAL', category: PROG, difficulty: 'EASY', problemType: 'Strings', tags: ['palindrome', 'strings'], time: 'O(n)', space: 'O(n)' },
  ),
  code(
    'FizzBuzz',
    'Read n and print the numbers 1 to n, one a line — but print Fizz for multiples of 3, Buzz for multiples of 5, and FizzBuzz for multiples of both.',
    'python',
    {
      solution: 'n = int(input())\nfor i in range(1, n + 1):\n    if i % 15 == 0:\n        print("FizzBuzz")\n    elif i % 3 == 0:\n        print("Fizz")\n    elif i % 5 == 0:\n        print("Buzz")\n    else:\n        print(i)',
      tests: [['5', '1\n2\nFizz\n4\nBuzz'], ['15', '1\n2\nFizz\n4\nBuzz\nFizz\n7\n8\nFizz\nBuzz\n11\nFizz\n13\n14\nFizzBuzz'], ['3', '1\n2\nFizz']],
      constraints: ['1 ≤ n ≤ 100'],
      hints: ['Test the multiple of 15 first, or it never gets reached.'],
    },
    { place: 'GENERAL', category: PROG, difficulty: 'EASY', problemType: 'Algorithm design', tags: ['fizzbuzz', 'conditionals'], time: 'O(n)', space: 'O(1)' },
  ),
  code(
    'Swap two numbers without a third variable',
    'Read two integers on one line and print them swapped, separated by a space. Do it without declaring a temporary variable.',
    'c',
    {
      solution: '#include <stdio.h>\n\nint main(void) {\n    int a, b;\n    scanf("%d %d", &a, &b);\n    a = a + b;\n    b = a - b;\n    a = a - b;\n    printf("%d %d\\n", a, b);\n    return 0;\n}\n',
      tests: [['3 7', '7 3'], ['-1 1', '1 -1'], ['0 5', '5 0']],
      hints: ['Addition and subtraction will do it; so will three XORs.'],
    },
    { place: 'GENERAL', category: PROG, difficulty: 'MEDIUM', problemType: 'Mathematics', tags: ['swap', 'arithmetic'], time: 'O(1)', space: 'O(1)' },
  ),

  // ── B.E. ──
  code(
    'Sum of an array',
    'Read n on the first line, then n integers on the second line separated by spaces. Print their sum.',
    'c',
    {
      solution: '#include <stdio.h>\n\nint main(void) {\n    int n;\n    scanf("%d", &n);\n    long long sum = 0;\n    for (int i = 0; i < n; i++) {\n        int x;\n        scanf("%d", &x);\n        sum += x;\n    }\n    printf("%lld\\n", sum);\n    return 0;\n}\n',
      tests: [['4\n1 2 3 4', '10'], ['1\n-5', '-5'], ['5\n10 20 30 40 50', '150']],
      constraints: ['1 ≤ n ≤ 1000'],
    },
    { place: { degree: 'B.E.' }, category: PROG, difficulty: 'EASY', problemType: 'Data structures', tags: ['arrays', 'loops'], time: 'O(n)', space: 'O(1)' },
  ),
  code(
    'Celsius to Fahrenheit',
    'Read a temperature in Celsius (it may have a decimal part) and print it in Fahrenheit, to one decimal place.',
    'python',
    { solution: 'c = float(input())\nprint(f"{c * 9 / 5 + 32:.1f}")', tests: [['100', '212.0'], ['0', '32.0'], ['37.5', '99.5'], ['-40', '-40.0']], hints: ['F = C × 9/5 + 32.'] },
    { place: { degree: 'B.E.' }, category: 'Engineering computation', difficulty: 'EASY', problemType: 'Mathematics', tags: ['formula', 'formatting'], time: 'O(1)', space: 'O(1)' },
  ),
  code(
    'Simple interest',
    'Read the principal, the annual rate per cent and the time in years, each on its own line. Print the simple interest to two decimal places.',
    'java',
    {
      solution:
        'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        double p = sc.nextDouble();\n        double r = sc.nextDouble();\n        double t = sc.nextDouble();\n        System.out.printf("%.2f%n", p * r * t / 100);\n    }\n}\n',
      tests: [['1000\n5\n2', '100.00'], ['5000\n7.5\n3', '1125.00'], ['250\n4\n1', '10.00']],
      hints: ['Simple interest = P × R × T ÷ 100.'],
    },
    { place: { degree: 'B.E.' }, category: 'Engineering computation', difficulty: 'EASY', problemType: 'Mathematics', tags: ['formula'], time: 'O(1)', space: 'O(1)' },
  ),
  code(
    'Greatest common divisor',
    'Read two positive integers on one line and print their GCD.',
    'cpp',
    {
      solution: '#include <iostream>\nusing namespace std;\n\nint main() {\n    long long a, b;\n    cin >> a >> b;\n    while (b) {\n        long long t = a % b;\n        a = b;\n        b = t;\n    }\n    cout << a << endl;\n    return 0;\n}\n',
      tests: [['12 18', '6'], ['7 13', '1'], ['100 75', '25'], ['9 9', '9']],
      constraints: ['1 ≤ a, b ≤ 10^9'],
      hints: ['Euclid’s algorithm: replace (a, b) with (b, a mod b) until b is 0.'],
    },
    { place: { degree: 'B.E.' }, category: PROG, difficulty: 'MEDIUM', problemType: 'Mathematics', tags: ['gcd', 'euclid'], time: 'O(log min(a, b))', space: 'O(1)' },
  ),
  code(
    'Prime check',
    'Read an integer n and print Prime when it is a prime number, otherwise Not prime.',
    'c',
    {
      solution:
        '#include <stdio.h>\n\nint main(void) {\n    long long n;\n    scanf("%lld", &n);\n    if (n < 2) {\n        printf("Not prime\\n");\n        return 0;\n    }\n    for (long long i = 2; i * i <= n; i++) {\n        if (n % i == 0) {\n            printf("Not prime\\n");\n            return 0;\n        }\n    }\n    printf("Prime\\n");\n    return 0;\n}\n',
      tests: [['7', 'Prime'], ['1', 'Not prime'], ['9', 'Not prime'], ['97', 'Prime'], ['2', 'Prime']],
      constraints: ['0 ≤ n ≤ 10^12'],
      hints: ['Trial division only has to reach √n.', '0 and 1 are not prime; 2 is.'],
    },
    { place: { degree: 'B.E.' }, category: PROG, difficulty: 'MEDIUM', problemType: 'Mathematics', tags: ['primes'], time: 'O(√n)', space: 'O(1)' },
  ),

  // ── MCA ──
  code(
    'Most frequent word',
    'Read one line of lower-case words separated by single spaces. Print the word that appears most often; if several tie, print whichever comes first in the line.',
    'python',
    {
      solution:
        'words = input().split()\ncounts = {}\nfor w in words:\n    counts[w] = counts.get(w, 0) + 1\nbest = max(counts, key=lambda w: (counts[w], -words.index(w)))\nprint(best)',
      tests: [['the cat sat on the mat the end', 'the'], ['a b b a c', 'a'], ['solo', 'solo']],
      hints: ['A dictionary of counts, then pick the largest.', 'For a tie, the earlier first appearance wins.'],
    },
    { place: { degree: 'MCA' }, category: DSA, difficulty: 'MEDIUM', problemType: 'Strings', tags: ['hashing', 'counting'], time: 'O(n)', space: 'O(n)' },
  ),
  code(
    'Sort an array',
    'Read n on the first line, then n integers on the second. Print them in ascending order on one line, separated by single spaces.',
    'java',
    {
      solution:
        'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        int n = sc.nextInt();\n        int[] a = new int[n];\n        for (int i = 0; i < n; i++) a[i] = sc.nextInt();\n        Arrays.sort(a);\n        StringBuilder sb = new StringBuilder();\n        for (int i = 0; i < n; i++) {\n            if (i > 0) sb.append(\' \');\n            sb.append(a[i]);\n        }\n        System.out.println(sb.toString());\n    }\n}\n',
      tests: [['5\n4 1 5 2 3', '1 2 3 4 5'], ['3\n-1 -5 0', '-5 -1 0'], ['1\n42', '42']],
      constraints: ['1 ≤ n ≤ 10^5'],
    },
    { place: { degree: 'MCA' }, category: DSA, difficulty: 'EASY', problemType: 'Searching & sorting', tags: ['sorting', 'arrays'], time: 'O(n log n)', space: 'O(n)' },
  ),
  code(
    'Binary search',
    'Read n and a target on the first line, then n integers in ascending order on the second. Print the 0-based index of the target, or -1 when it is not there.',
    'cpp',
    {
      solution:
        '#include <iostream>\n#include <vector>\nusing namespace std;\n\nint main() {\n    int n, target;\n    cin >> n >> target;\n    vector<int> a(n);\n    for (int i = 0; i < n; i++) cin >> a[i];\n    int lo = 0, hi = n - 1, found = -1;\n    while (lo <= hi) {\n        int mid = lo + (hi - lo) / 2;\n        if (a[mid] == target) { found = mid; break; }\n        if (a[mid] < target) lo = mid + 1; else hi = mid - 1;\n    }\n    cout << found << endl;\n    return 0;\n}\n',
      tests: [['5 3\n1 2 3 4 5', '2'], ['5 6\n1 2 3 4 5', '-1'], ['1 7\n7', '0'], ['4 1\n1 3 5 7', '0']],
      constraints: ['1 ≤ n ≤ 10^5', 'The array is already sorted'],
      hints: ['Compute the midpoint as lo + (hi - lo) / 2 so it cannot overflow.'],
    },
    { place: { degree: 'MCA' }, category: DSA, difficulty: 'MEDIUM', problemType: 'Searching & sorting', tags: ['binary search'], time: 'O(log n)', space: 'O(n)' },
  ),
  code(
    'Remove duplicates, keep the order',
    'Read one line of integers separated by spaces. Print them with later repeats dropped, keeping the order they first appeared in.',
    'python',
    {
      solution: 'seen = set()\nout = []\nfor x in input().split():\n    if x not in seen:\n        seen.add(x)\n        out.append(x)\nprint(" ".join(out))',
      tests: [['1 2 1 3 2 4', '1 2 3 4'], ['5 5 5', '5'], ['9 8 7', '9 8 7']],
      hints: ['A set remembers what has been seen; a list keeps the order.'],
    },
    { place: { degree: 'MCA' }, category: DSA, difficulty: 'EASY', problemType: 'Data structures', tags: ['sets', 'dedupe'], time: 'O(n)', space: 'O(n)' },
  ),

  // ── CSE ──
  code(
    'Balanced parentheses',
    'Read one line of brackets — (), [] and {}. Print Balanced when every bracket is closed in the right order, otherwise Not balanced.',
    'cpp',
    {
      solution:
        '#include <iostream>\n#include <stack>\n#include <string>\nusing namespace std;\n\nint main() {\n    string s;\n    getline(cin, s);\n    stack<char> st;\n    bool ok = true;\n    for (char c : s) {\n        if (c == \'(\' || c == \'[\' || c == \'{\') st.push(c);\n        else if (c == \')\' || c == \']\' || c == \'}\') {\n            char want = c == \')\' ? \'(\' : c == \']\' ? \'[\' : \'{\';\n            if (st.empty() || st.top() != want) { ok = false; break; }\n            st.pop();\n        }\n    }\n    cout << ((ok && st.empty()) ? "Balanced" : "Not balanced") << endl;\n    return 0;\n}\n',
      tests: [['({[]})', 'Balanced'], ['(]', 'Not balanced'], ['(()', 'Not balanced'], ['[]{}()', 'Balanced']],
      hints: ['Push each opening bracket; on a closing one, the top of the stack must be its match.', 'The stack must be empty at the end.'],
    },
    { place: { degree: 'B.E.', dept: 'CSE' }, category: DSA, difficulty: 'MEDIUM', problemType: 'Data structures', tags: ['stack', 'parsing'], time: 'O(n)', space: 'O(n)' },
  ),
  code(
    'Middle element',
    'Read n on the first line, then n integers on the second. Print the middle element; when n is even, print the second of the two middle ones.',
    'python',
    { solution: 'n = int(input())\na = input().split()\nprint(a[n // 2])', tests: [['5\n1 2 3 4 5', '3'], ['4\n10 20 30 40', '30'], ['1\n9', '9']], constraints: ['1 ≤ n ≤ 10^5'], hints: ['Integer division by 2 lands on the right index for both cases.'] },
    { place: { degree: 'B.E.', dept: 'CSE' }, category: DSA, difficulty: 'EASY', problemType: 'Data structures', tags: ['arrays', 'indexing'], time: 'O(n)', space: 'O(n)' },
  ),
  code(
    'Count the set bits',
    'Read a non-negative integer and print how many 1s are in its binary form.',
    'java',
    {
      solution: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        long n = sc.nextLong();\n        int count = 0;\n        while (n != 0) {\n            n &= n - 1;\n            count++;\n        }\n        System.out.println(count);\n    }\n}\n',
      tests: [['7', '3'], ['0', '0'], ['8', '1'], ['255', '8']],
      constraints: ['0 ≤ n ≤ 10^18'],
      hints: ['n & (n - 1) clears the lowest set bit, so the loop runs once per 1.'],
    },
    { place: { degree: 'B.E.', dept: 'CSE' }, category: 'Computer architecture', difficulty: 'MEDIUM', problemType: 'Algorithm design', tags: ['bit manipulation'], time: 'O(number of set bits)', space: 'O(1)' },
  ),

  // ── ECE ──
  code(
    'Decimal to binary',
    'Read a non-negative integer and print its binary form, with no leading zeros. Print 0 for zero.',
    'c',
    {
      solution:
        '#include <stdio.h>\n\nint main(void) {\n    long long n;\n    scanf("%lld", &n);\n    if (n == 0) {\n        printf("0\\n");\n        return 0;\n    }\n    char buf[64];\n    int k = 0;\n    while (n > 0) {\n        buf[k++] = (char)(\'0\' + (n & 1));\n        n >>= 1;\n    }\n    for (int i = k - 1; i >= 0; i--) putchar(buf[i]);\n    putchar(\'\\n\');\n    return 0;\n}\n',
      tests: [['10', '1010'], ['0', '0'], ['1', '1'], ['255', '11111111']],
      constraints: ['0 ≤ n ≤ 10^18'],
      hints: ['Collect the remainders of division by 2, then print them in reverse.'],
    },
    { place: { degree: 'B.E.', dept: 'ECE' }, category: 'Digital electronics', difficulty: 'MEDIUM', problemType: 'Algorithm design', tags: ['number systems', 'binary'], time: 'O(log n)', space: 'O(log n)' },
  ),
  code(
    'Even parity bit',
    'Read a string of 0s and 1s and print the even parity bit for it — 1 when the number of 1s is odd, so that the total becomes even, otherwise 0.',
    'python',
    { solution: 'bits = input().strip()\nprint(bits.count("1") % 2)', tests: [['1011', '1'], ['1001', '0'], ['0000', '0'], ['1', '1']], hints: ['Even parity makes the count of 1s even, so the bit is the count mod 2.'] },
    { place: { degree: 'B.E.', dept: 'ECE' }, category: 'Digital communication', difficulty: 'EASY', problemType: 'Algorithm design', tags: ['parity', 'error detection'], time: 'O(n)', space: 'O(1)' },
  ),

  // ── EEE ──
  code(
    'Resistors in parallel',
    'Read n on the first line, then n resistance values in ohms on the second. Print the equivalent parallel resistance to two decimal places.',
    'python',
    {
      solution: 'n = int(input())\nvals = [float(x) for x in input().split()]\ntotal = sum(1 / r for r in vals)\nprint(f"{1 / total:.2f}")',
      tests: [['2\n10 10', '5.00'], ['3\n6 6 6', '2.00'], ['1\n47', '47.00']],
      constraints: ['Every resistance is greater than 0'],
      hints: ['1/Req = 1/R1 + 1/R2 + … — sum the reciprocals, then invert.'],
    },
    { place: { degree: 'B.E.', dept: 'EEE' }, category: 'Circuit theory', difficulty: 'MEDIUM', problemType: 'Mathematics', tags: ['resistors', 'parallel'], time: 'O(n)', space: 'O(n)' },
  ),
  code(
    'Electrical power',
    'Read the voltage in volts and the current in amperes on one line. Print the power in watts, to two decimal places.',
    'c',
    {
      solution: '#include <stdio.h>\n\nint main(void) {\n    double v, i;\n    scanf("%lf %lf", &v, &i);\n    printf("%.2f\\n", v * i);\n    return 0;\n}\n',
      tests: [['230 2', '460.00'], ['12 0.5', '6.00'], ['415 10', '4150.00']],
      hints: ['P = V × I.'],
    },
    { place: { degree: 'B.E.', dept: 'EEE' }, category: 'Basic electrical engineering', difficulty: 'EASY', problemType: 'Mathematics', tags: ['power', 'formula'], time: 'O(1)', space: 'O(1)' },
  ),

  // ── MECH ──
  code(
    'Stress on a bar',
    'Read the force in newtons and the cross-sectional area in square millimetres on one line. Print the stress in N/mm², to two decimal places.',
    'python',
    { solution: 'f, a = (float(x) for x in input().split())\nprint(f"{f / a:.2f}")', tests: [['1000 50', '20.00'], ['2500 100', '25.00'], ['750 25', '30.00']], constraints: ['The area is greater than 0'], hints: ['Stress = force ÷ area.'] },
    { place: { degree: 'B.E.', dept: 'MECH' }, category: 'Strength of materials', difficulty: 'EASY', problemType: 'Mathematics', tags: ['stress', 'formula'], time: 'O(1)', space: 'O(1)' },
  ),
  code(
    'Volume of a cylinder',
    'Read the radius and the height on one line. Print the volume to two decimal places, taking π as 3.14159.',
    'cpp',
    {
      solution: '#include <iostream>\n#include <iomanip>\nusing namespace std;\n\nint main() {\n    double r, h;\n    cin >> r >> h;\n    cout << fixed << setprecision(2) << 3.14159 * r * r * h << endl;\n    return 0;\n}\n',
      tests: [['2 5', '62.83'], ['1 1', '3.14'], ['3 10', '282.74']],
      hints: ['V = πr²h.'],
    },
    { place: { degree: 'B.E.', dept: 'MECH' }, category: 'Engineering mechanics', difficulty: 'EASY', problemType: 'Mathematics', tags: ['volume', 'formula'], time: 'O(1)', space: 'O(1)' },
  ),

  // ── CIVIL ──
  code(
    'Area of a trapezoid',
    'Read the two parallel sides and the height on one line. Print the area to two decimal places.',
    'python',
    { solution: 'a, b, h = (float(x) for x in input().split())\nprint(f"{(a + b) * h / 2:.2f}")', tests: [['4 6 5', '25.00'], ['10 10 2', '20.00'], ['3 7 1.5', '7.50']], hints: ['Area = ½ × (a + b) × h.'] },
    { place: { degree: 'B.E.', dept: 'CIVIL' }, category: 'Surveying', difficulty: 'EASY', problemType: 'Mathematics', tags: ['area', 'formula'], time: 'O(1)', space: 'O(1)' },
  ),
  code(
    'Bricks for a wall',
    'A wall is given in metres as length, height and thickness on one line. One brick with mortar measures 0.2 × 0.1 × 0.1 m. Print how many whole bricks the wall needs, rounded down.',
    'java',
    {
      solution:
        'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        double l = sc.nextDouble();\n        double h = sc.nextDouble();\n        double t = sc.nextDouble();\n        double brick = 0.2 * 0.1 * 0.1;\n        System.out.println((long) Math.floor(l * h * t / brick));\n    }\n}\n',
      tests: [['10 3 0.2', '3000'], ['5 2 0.1', '500'], ['1 1 0.1', '50']],
      hints: ['Divide the wall’s volume by one brick’s volume, then round down.'],
    },
    { place: { degree: 'B.E.', dept: 'CIVIL' }, category: 'Building construction', difficulty: 'MEDIUM', problemType: 'Mathematics', tags: ['estimation', 'quantity'], time: 'O(1)', space: 'O(1)' },
  ),
];

// ───────────── Writing them ─────────────

async function main() {
  const wanted = process.argv.slice(2).join(' ').trim();
  const college = wanted
    ? await prisma.college.findFirst({ where: { name: { contains: wanted, mode: 'insensitive' } }, select: { id: true, name: true } })
    : (await prisma.lmsCourse.groupBy({ by: ['collegeId'], _count: { _all: true }, orderBy: { _count: { collegeId: 'desc' } }, take: 1 }).then(async (r) =>
        r[0] ? prisma.college.findUnique({ where: { id: r[0].collegeId }, select: { id: true, name: true } }) : null,
      ));
  if (!college) throw new Error(wanted ? `No college matching “${wanted}”` : 'No college with LMS courses — pass a college name');

  const degrees = await prisma.degree.findMany({ where: { collegeId: college.id }, select: { id: true, shortName: true, departments: { select: { id: true, code: true } } } });
  const degreeBy = new Map(degrees.map((d) => [d.shortName, d]));
  // Whoever set the college up owns the seeded questions, so the page's "Mine" filter and "Added by" read sensibly.
  const owner = await prisma.user.findFirst({ where: { collegeId: college.id, kind: { not: 'STUDENT' } }, select: { id: true }, orderBy: { createdAt: 'asc' } });

  /** The place fields for a draft — a degree or department this college doesn't have is reported, not guessed at. */
  const placeOf = (p: Place, label: string) => {
    if (p === 'GENERAL') return { scope: 'GENERAL' as const, degreeId: null, departmentId: null };
    const degree = degreeBy.get(p.degree);
    if (!degree) throw new Error(`${label}: this college has no degree “${p.degree}” (it has ${[...degreeBy.keys()].join(', ') || 'none'})`);
    if (!('dept' in p)) return { scope: 'DEGREE' as const, degreeId: degree.id, departmentId: null };
    const dept = degree.departments.find((d) => d.code === p.dept);
    if (!dept) throw new Error(`${label}: ${p.degree} has no department “${p.dept}” (it has ${degree.departments.map((d) => d.code).join(', ') || 'none'})`);
    return { scope: 'DEPARTMENT' as const, degreeId: degree.id, departmentId: dept.id };
  };

  const existing = new Set((await prisma.lmsBankQuestion.findMany({ where: { collegeId: college.id }, select: { type: true, prompt: true } })).map(promptKey));

  const rows: Prisma.LmsBankQuestionCreateManyInput[] = [];
  let skipped = 0;
  for (const [i, d] of [...MCQ, ...PROGRAMS].entries()) {
    const label = `#${i + 1} ${d.type}`;
    const place = placeOf(d.place, label);
    // The server's own rules, so nothing here can be stored in a shape the app could not read back.
    const parsed = bankInput.safeParse({
      type: d.type,
      prompt: d.prompt,
      options: d.options ?? [],
      answer: d.answer ?? null,
      marks: d.marks ?? 1,
      difficulty: d.difficulty,
      explanation: d.explanation ?? null,
      config: d.config ?? null,
      required: false,
      scope: place.scope,
      degreeId: place.degreeId,
      departmentId: place.departmentId,
      category: d.category,
      problemType: d.problemType ?? null,
      topics: [],
      tags: d.tags ?? [],
      timeComplexity: d.time ?? null,
      spaceComplexity: d.space ?? null,
      isActive: true,
    });
    if (!parsed.success) throw new Error(`${label} is not a valid question: ${parsed.error.issues.map((x) => `${x.path.join('.')} ${x.message}`).join('; ')}`);
    const v = parsed.data;
    const key = promptKey(v);
    if (existing.has(key)) {
      skipped++;
      continue;
    }
    existing.add(key);
    rows.push({
      collegeId: college.id,
      ...questionData(v),
      scope: v.scope,
      group: groupOf(v.type),
      degreeId: place.degreeId,
      departmentId: place.departmentId,
      degreeName: null,
      departmentName: null,
      category: v.category,
      problemType: v.problemType,
      topics: v.topics,
      tags: v.tags,
      timeComplexity: v.timeComplexity,
      spaceComplexity: v.spaceComplexity,
      isActive: v.isActive,
      createdById: owner?.id ?? null,
    });
  }

  if (rows.length) await prisma.lmsBankQuestion.createMany({ data: rows });

  const counts = await prisma.lmsBankQuestion.groupBy({ by: ['group', 'scope'], where: { collegeId: college.id }, _count: { _all: true } });
  console.log(`\n${college.name}: added ${rows.length}${skipped ? `, skipped ${skipped} already there` : ''}.`);
  console.log('\nThe bank now holds:');
  for (const group of ['MCQ', 'PROGRAM'] as const) {
    const mine = counts.filter((c) => c.group === group);
    const total = mine.reduce((n, c) => n + c._count._all, 0);
    console.log(`  ${group.padEnd(8)} ${String(total).padStart(3)}  (${mine.map((c) => `${c.scope.toLowerCase()} ${c._count._all}`).join(', ') || 'none'})`);
  }
  const langs = await prisma.lmsBankQuestion.findMany({ where: { collegeId: college.id, group: 'PROGRAM' }, select: { config: true } });
  const byLang = new Map<string, number>();
  for (const r of langs) {
    const l = ((r.config as { language?: string } | null)?.language ?? '?') as string;
    byLang.set(l, (byLang.get(l) ?? 0) + 1);
  }
  console.log(`  languages  ${[...byLang.entries()].map(([l, n]) => `${l} ${n}`).join(', ')}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
