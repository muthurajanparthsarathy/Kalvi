/**
 * Programs the rules can write on their own, for the requests teachers make most — Fibonacci, factorial, a times
 * table, largest / average / product of their numbers … — with the values in the request. They run through the same
 * step-by-step engine as the AI's programs (python.ts → scenes.ts), so they work when the local AI is off or not
 * answering, and the rules never fall back on an unrelated template for them. Anything else needs the AI (or a template).
 */

export type Recipe = { id: string; title: string; summary: string; code: string };

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const num = (s: string | undefined) => (s === undefined ? undefined : Number(s));

/** The longest run of numbers written together: "5, 2, 1, 4", "4 8 15 16 23". */
function listOf(text: string): number[] {
  const t = text.replace(/(?<![\d.,]\s*)\b\d{1,2}\s*(?:numbers?|elements?|values?|items?|integers?|terms?)\b/gi, ' ');
  const runs = [...t.matchAll(/(?<![\w.])-?\d+(?:\.\d+)?(?:\s*(?:,|;|\band\b|&|\s)\s*-?\d+(?:\.\d+)?)+(?![\w.])/g)].map((m) =>
    m[0]
      .split(/\s*(?:,|;|\band\b|&)\s*|\s+/)
      .filter(Boolean)
      .map(Number)
      .filter(Number.isFinite),
  );
  return runs.sort((a, b) => b.length - a.length)[0] ?? [];
}
/** "n = 10", "first 10", "10 terms", "up to 10", "of 5" — else the first number. */
function countIn(text: string): number | undefined {
  const m =
    /\bn\s*=\s*(\d+)/i.exec(text) ??
    /\bfirst\s+(\d+)/i.exec(text) ??
    /(\d+)\s*(?:terms?|numbers?|elements?|values?|times)\b/i.exec(text) ??
    /\b(?:up\s*to|upto|till|until|of)\s+(\d+)/i.exec(text) ??
    /(?<![\w.])(\d+)(?![\w.])/.exec(text);
  return num(m?.[1]);
}
const wholeNumbers = (text: string) => [...text.matchAll(/(?<![\w.])(-?\d+)(?![\w.])/g)].map((m) => Number(m[1]));
/** A word given in quotes, or after "word" / "string" / "in". */
function wordIn(text: string): string | undefined {
  const q = /["'“‘]([^"'”’\n]{1,30})["'”’]/.exec(text);
  if (q) return q[1]!.trim();
  const w = /\b(?:word|string|text|in)\s+([A-Za-z]{2,20})\b/i.exec(text);
  return w?.[1];
}
const py = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
const list = (xs: number[]) => `[${xs.join(', ')}]`;

// Twists a built-in program doesn't follow: an order, a position, a condition, a particular way of writing it.
const TWIST = /\b(?:recurs\w*|functions?|def|methods?|class|second|third|fourth|fifth|nth|kth|\d+(?:st|nd|rd|th)|only|except|excluding|exclude|between|divisible|multiples?\s+of|until|unless|while\s+loop|using\s+while|do\s+while|comprehension|dictionar\w*|dict|without\s+(?:using|loops?|a\s+loop)|descending|ascending|sort\w*|reverse\s+order|backwards?|negative|decimal\s+places?|round\w*)\b/i;
const TASKS = [
  /\bsum\b|\btotal\b|\badd\w*|koott?u/i,
  /multipl\w*|product|perukk/i,
  /largest|biggest|greatest|maximum|\bmax\b|periya/i,
  /smallest|minimum|\bmin\b|siriya|chinna/i,
  /average|\bmean\b|sarasari/i,
  /\beven\b/i,
  /\bodd\b/i,
  /factorial/i,
  /fib+on+ac+i/i,
  /\bprime/i,
  /reverse|thalaikeezh/i,
  /palindrome/i,
  /vowel/i,
  /\bgcd\b|\bhcf\b/i,
  /\blcm\b/i,
  /\bpower\b/i,
  /\btable\b/i,
  /digit/i,
  /search/i,
  /squares?\b|\bcubes?\b/i,
  /subtract|minus|kazhi/i,
];

/**
 * A standard request the rules' own program does exactly — "Fibonacci, first 8 terms", "factorial of 5", "largest of
 * 4, 9, 2" — with no twist it couldn't follow ("second largest", "using recursion", "sum and average"). These are
 * built straight from the request's values (exact and instant); anything else goes to the AI.
 */
export function standardRecipe(text: string): Recipe | null {
  const r = recipeFor(text);
  if (!r || TWIST.test(text)) return null;
  if (/\b(?:and|also|then|plus)\b/i.test(text) && TASKS.filter((re) => re.test(text)).length >= 2 && r.id !== 'digit-sum') return null;
  return r;
}

export function recipeFor(text: string): Recipe | null {
  const t = text.toLowerCase();
  const has = (re: RegExp) => re.test(t);

  if (has(/fib+on+ac+i|fibo\b|fib series/)) {
    const n = clamp(countIn(text.replace(/\b0\s*,?\s*1\b/, ' ')) ?? 10, 2, 20);
    const seeds = listOf(text).slice(0, 2);
    const [a, b] = seeds.length === 2 && seeds.every(Number.isInteger) && seeds[0]! <= seeds[1]! && seeds[1]! <= 5 ? seeds : [0, 1];
    return {
      id: 'fibonacci',
      title: 'Fibonacci series',
      summary: `Starts with ${a} and ${b}; every next term is the sum of the two before it, until there are ${n} terms.`,
      code: `n = ${n}\nseries = [${a}, ${b}]\nfor i in range(2, n):\n    next_term = series[i - 1] + series[i - 2]\n    series.append(next_term)\nprint(series)`,
    };
  }
  if (has(/factorial|\d+\s*!(?!=)/)) {
    const n = clamp(countIn(text) ?? 5, 0, 20);
    return { id: 'factorial', title: `Factorial of ${n}`, summary: `Multiplies 1 × 2 × … × ${n}, one number at a time.`, code: `n = ${n}\nfact = 1\nfor i in range(1, n + 1):\n    fact = fact * i\nprint(f'{n}! = {fact}')` };
  }
  if (has(/(?:multiplication|times)\s+table|table\s+of\s+\d+|\d+\s*(?:st|nd|rd|th)?\s+table|vaa?i?ppaa?du|vaipadu/)) {
    const of = num(/table\s+of\s+(\d+)/i.exec(text)?.[1] ?? /(\d+)\s*(?:st|nd|rd|th)?\s+(?:multiplication\s+|times\s+)?table/i.exec(text)?.[1] ?? /(?<![\w.])(\d+)(?![\w.])/.exec(text)?.[1]) ?? 2;
    const upto = clamp(num(/\b(?:up\s*to|upto|till|until|to)\s+(\d+)/i.exec(text)?.[1]) ?? 10, 1, 12);
    return { id: 'times-table', title: `Times table of ${of}`, summary: `Multiplies ${of} by 1 to ${upto}, one line at a time.`, code: `num = ${of}\nfor i in range(1, ${upto + 1}):\n    result = num * i\n    print(f'{num} x {i} = {result}')` };
  }
  if (has(/\bgcd\b|\bhcf\b|greatest common/)) {
    const [a = 48, b = 18] = wholeNumbers(text).filter((x) => x > 0);
    return { id: 'gcd', title: `GCD of ${a} and ${b}`, summary: 'Euclid’s method: replace the pair by (smaller, remainder) until the remainder is 0.', code: `a = ${a}\nb = ${b}\nwhile b != 0:\n    a, b = b, a % b\nprint('GCD:', a)` };
  }
  if (has(/\blcm\b|least common multiple/)) {
    const [a = 4, b = 6] = wholeNumbers(text).filter((x) => x > 0);
    return { id: 'lcm', title: `LCM of ${a} and ${b}`, summary: 'Finds the GCD first, then LCM = a × b ÷ GCD.', code: `a = ${a}\nb = ${b}\nx, y = a, b\nwhile y != 0:\n    x, y = y, x % y\nlcm = a * b // x\nprint('LCM:', lcm)` };
  }
  if (has(/sum of (?:the )?digits|digits? sum|digit(?:s)? (?:la|ah|a)? ?(?:sum|kootu)/)) {
    const n = Math.abs(wholeNumbers(text).find((x) => Math.abs(x) >= 10) ?? 4721);
    return { id: 'digit-sum', title: `Sum of the digits of ${n}`, summary: 'Takes the last digit with % 10, adds it, and drops it with // 10 until nothing is left.', code: `num = ${n}\ntotal = 0\nwhile num > 0:\n    digit = num % 10\n    total = total + digit\n    num = num // 10\nprint('Sum of digits:', total)` };
  }
  if (has(/\bprime\b/)) {
    const n = Math.abs(wholeNumbers(text)[0] ?? 29);
    return {
      id: 'prime',
      title: `Is ${n} prime?`,
      summary: `Tries dividing ${n} by 2, 3, … up to its square root; any exact division means it isn’t prime.`,
      code: `n = ${n}\nis_prime = n > 1\nfor d in range(2, n):\n    if d * d > n:\n        break\n    if n % d == 0:\n        is_prime = False\n        break\nprint(n, 'is prime' if is_prime else 'is not prime')`,
    };
  }
  if (has(/\bpower\b|raised to|\bexponent/)) {
    const [base = 2, exp = 5] = wholeNumbers(text).filter((x) => x >= 0);
    const e = clamp(exp, 0, 20);
    return { id: 'power', title: `${base} to the power ${e}`, summary: `Multiplies ${base} by itself ${e} times.`, code: `base = ${base}\nexp = ${e}\nresult = 1\nfor i in range(exp):\n    result = result * base\nprint(base, '**', exp, '=', result)` };
  }
  if (has(/vowels?/)) {
    const w = wordIn(text) ?? 'education';
    return { id: 'vowels', title: `Vowels in “${w}”`, summary: 'Looks at each letter and counts the ones that are vowels.', code: `word = ${py(w)}\ncount = 0\nfor ch in word.lower():\n    if ch in 'aeiou':\n        count = count + 1\nprint('Vowels:', count)` };
  }
  if (has(/palindrome/)) {
    const w = wordIn(text) ?? String(wholeNumbers(text).find((x) => x >= 10) ?? 'madam');
    return {
      id: 'palindrome',
      title: `Is “${w}” a palindrome?`,
      summary: 'Builds the word backwards one letter at a time, then compares it with the original.',
      code: `word = ${py(w)}\nreversed_word = ''\nfor ch in word:\n    reversed_word = ch + reversed_word\nif reversed_word == word:\n    print(word, 'is a palindrome')\nelse:\n    print(word, 'is not a palindrome')`,
    };
  }
  if (has(/reverse|thalaikeezh/) && !listOf(text).length) {
    const w = wordIn(text);
    const n = wholeNumbers(text).find((x) => x >= 10);
    if (!w && n !== undefined)
      return { id: 'reverse-number', title: `Reverse ${n}`, summary: 'Takes the last digit each time and adds it to the end of the reversed number.', code: `num = ${n}\nrev = 0\nwhile num > 0:\n    rev = rev * 10 + num % 10\n    num = num // 10\nprint('Reversed:', rev)` };
    const s = w ?? 'python';
    return { id: 'reverse', title: `Reverse “${s}”`, summary: 'Puts each letter in front of the ones before it, building the word backwards.', code: `text = ${py(s)}\nreversed_text = ''\nfor ch in text:\n    reversed_text = ch + reversed_text\nprint(reversed_text)` };
  }

  // The teacher's own numbers, then what to do with them.
  const xs = listOf(text);
  if (xs.length < 2) return null;
  const nums = list(xs.slice(0, 10));
  if (has(/multipl|product|perukk/))
    return { id: 'product', title: 'Product of the numbers', summary: 'Multiplies the numbers one by one, starting from 1.', code: `nums = ${nums}\nproduct = 1\nfor n in nums:\n    product = product * n\nprint('Product:', product)` };
  if (has(/largest|biggest|greatest|maximum|\bmax\b|highest|periya/))
    return { id: 'largest', title: 'Largest number', summary: 'Keeps the largest value seen so far while going through the list once.', code: `nums = ${nums}\nlargest = nums[0]\nfor n in nums:\n    if n > largest:\n        largest = n\nprint('Largest:', largest)` };
  if (has(/smallest|minimum|\bmin\b|lowest|siriya|chinna/))
    return { id: 'smallest', title: 'Smallest number', summary: 'Keeps the smallest value seen so far while going through the list once.', code: `nums = ${nums}\nsmallest = nums[0]\nfor n in nums:\n    if n < smallest:\n        smallest = n\nprint('Smallest:', smallest)` };
  if (has(/average|\bmean\b|sarasari/))
    return { id: 'average', title: 'Average of the numbers', summary: 'Adds the numbers one by one, then divides the total by how many there are.', code: `nums = ${nums}\ntotal = 0\nfor n in nums:\n    total = total + n\naverage = total / len(nums)\nprint('Average:', average)` };
  if (has(/\beven\b/))
    return { id: 'count-even', title: 'Counting even numbers', summary: 'Checks each number with % 2 and counts the ones with no remainder.', code: `nums = ${nums}\ncount = 0\nfor n in nums:\n    if n % 2 == 0:\n        count = count + 1\nprint('Even numbers:', count)` };
  if (has(/\bodd\b/))
    return { id: 'count-odd', title: 'Counting odd numbers', summary: 'Checks each number with % 2 and counts the ones with a remainder of 1.', code: `nums = ${nums}\ncount = 0\nfor n in nums:\n    if n % 2 == 1:\n        count = count + 1\nprint('Odd numbers:', count)` };
  if (has(/squares?\b|\bcubes?\b/)) {
    const cube = has(/\bcubes?\b/);
    return { id: cube ? 'cubes' : 'squares', title: cube ? 'Cubes of the numbers' : 'Squares of the numbers', summary: `Works out each number’s ${cube ? 'cube' : 'square'}, one at a time.`, code: `nums = ${nums}\nfor n in nums:\n    result = n ${cube ? '* n * n' : '* n'}\n    print(n, '->', result)` };
  }
  if (has(/search|\bfind\b|locate|index of|thedu|kandupidi/)) {
    const target = num(/(?:search|find|locate|index of|for)\s+(-?\d+(?:\.\d+)?)/i.exec(text)?.[1]);
    if (target !== undefined) {
      const arr = list(xs.slice(0, 10));
      return {
        id: 'search',
        title: `Searching for ${target}`,
        summary: `Checks each item in turn until it finds ${target}.`,
        code: `nums = ${arr}\ntarget = ${target}\nfound = -1\nfor i in range(len(nums)):\n    if nums[i] == target:\n        found = i\n        break\nprint('Found at index', found)`,
      };
    }
  }
  if (has(/subtract|minus|kazhi/)) {
    const from = num(/from\s+(-?\d+)|(-?\d+)\s*(?:la|il)\s*irun?thu/i.exec(text)?.slice(1).find(Boolean));
    const take = from !== undefined ? xs.filter((x, i) => !(i === 0 && x === from)) : xs.slice(1);
    const start = from ?? xs[0]!;
    return { id: 'subtract', title: `Subtracting from ${start}`, summary: `Starts at ${start} and takes away each number in turn.`, code: `start = ${start}\nnums = ${list(take.slice(0, 10))}\nresult = start\nfor n in nums:\n    result = result - n\nprint('Result:', result)` };
  }
  if (has(/\bsum\b|total|\badd|kootu|koottu/))
    return { id: 'sum', title: 'Sum of the numbers', summary: 'Adds the numbers one by one, starting from 0.', code: `nums = ${nums}\ntotal = 0\nfor n in nums:\n    total = total + n\nprint('Total:', total)` };
  return null;
}
