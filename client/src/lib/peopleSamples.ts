/**
 * People → Bulk upload: what each column of the upload file holds, and the sample files built from it —
 * Excel (the list sheet + How to fill + the college's own codes), PDF (the layout a PDF list must follow) and CSV.
 * The Excel files check themselves as they're filled: drop-downs for gender, type, employment, degree, department,
 * section and year (from a hidden Lists sheet), rules for roll number / employee ID / email (right shape, never twice) and mobile,
 * a tip on every column, and red cells for a required one left empty or a value repeated.
 * Column names match the server's (college/people-import.ts FIELDS) so a filled sample uploads as it is.
 * Example rows use example.com addresses — the upload leaves those out by itself. No roles: people are added with their
 * details, and given roles in Roles & access.
 */
import { downloadXlsx, type Highlight, type Sheet, type Validation } from './xlsx';
import type { Structure } from './structure';

export type UploadGroup = 'students' | 'staff';
export type ColumnGuide = { label: string; required: boolean; what: string; example: string };

const list = (xs: string[], max = 5) => (xs.length > max ? `${xs.slice(0, max).join(', ')} …` : xs.join(', '));

/** The columns of the upload file, in order, with what to put in each. */
export function columnGuide(group: UploadGroup, s?: Structure | null, domain?: string | null): ColumnGuide[] {
  const degrees = (s?.degrees ?? []).filter((d) => s?.departments.some((x) => x.degreeId === d.id));
  const codes = [...new Set((s?.departments ?? []).map((d) => d.code))];
  const firstDegree = degrees[0];
  const firstDept = s?.departments.find((d) => d.degreeId === firstDegree?.id);
  const year = s?.now.ayStart ?? new Date().getFullYear();
  const mail = domain ? `@${domain}` : '@college.edu.in';
  if (group === 'students')
    return [
      { label: 'Roll number', required: true, what: 'Letters and digits, unique in the college', example: `${String(year).slice(2)}${firstDept?.code.slice(0, 2) ?? 'CS'}001` },
      { label: 'Student name', required: true, what: 'Full name as in college records', example: 'Priya' },
      { label: 'Initial', required: false, what: 'Family / father’s initial', example: 'R' },
      { label: 'Email', required: true, what: 'One per student — they sign in with it', example: `priya.r${mail}` },
      { label: 'Mobile', required: false, what: '10-digit mobile number', example: '98400 11111' },
      { label: 'Gender', required: true, what: 'Female, Male or Other', example: 'Female' },
      { label: 'Degree', required: true, what: degrees.length ? list(degrees.map((d) => d.shortName)) : 'A degree from Academic structure', example: firstDegree?.shortName ?? 'B.E.' },
      { label: 'Department', required: true, what: codes.length ? `Code — ${list(codes, 6)}` : 'Department code from Academic structure', example: firstDept?.code ?? 'CSE' },
      { label: 'Section', required: false, what: 'A section of their batch — A, B …', example: 'A' },
      { label: 'Admission year', required: true, what: 'Year they joined — the batch is worked out from it', example: String(year) },
    ];
  return [
    { label: 'Employee ID', required: false, what: 'Staff ID, unique in the college', example: 'EMP101' },
    { label: 'Name', required: true, what: 'Full name with title if you use one', example: 'Dr. Meena K.' },
    { label: 'Email', required: true, what: 'One per person — they sign in with it', example: `meena.k${mail}` },
    { label: 'Mobile', required: false, what: '10-digit mobile number', example: '98400 22222' },
    { label: 'Gender', required: false, what: 'Female, Male or Other', example: 'Female' },
    { label: 'Degree', required: false, what: 'Teaching staff: a degree from Settings → Dynamic fields (B.E, M.E …) — empty for non-teaching', example: firstDegree?.shortName ?? 'B.E' },
    { label: 'Department', required: false, what: 'A department from Settings → Dynamic fields — non-teaching staff: the department only', example: firstDept?.code ?? 'CSE' },
    { label: 'Designation', required: false, what: 'Assistant Professor, Lab Assistant …', example: 'Assistant Professor' },
    { label: 'Type', required: true, what: 'Teaching or Non-teaching', example: 'Teaching' },
    { label: 'Employment', required: true, what: 'Full time or Part time', example: 'Full time' },
  ];
}

/** Two example rows (example.com, so they're left out if the sample is uploaded as it is). */
function examples(group: UploadGroup, guide: ColumnGuide[]) {
  const first = guide.map((c) => c.example);
  const second = [...first];
  const set = (row: string[], label: string, v: string) => {
    const i = guide.findIndex((c) => c.label === label);
    if (i >= 0) row[i] = v;
  };
  if (group === 'students') {
    set(
      second,
      'Roll number',
      guide[0]!.example.replace(/\d+$/, (d) => String(Number(d) + 1).padStart(d.length, '0')),
    );
    set(second, 'Student name', 'Arun');
    set(second, 'Initial', 'K');
    set(second, 'Gender', 'Male');
    set(second, 'Mobile', '98400 33333');
    set(first, 'Email', 'priya.r@example.com');
    set(second, 'Email', 'arun.k@example.com');
  } else {
    set(second, 'Employee ID', 'EMP102');
    set(second, 'Name', 'Mr. Ravi S.');
    set(second, 'Gender', 'Male');
    set(second, 'Mobile', '98400 44444');
    set(second, 'Designation', 'Lab Assistant');
    set(second, 'Type', 'Non-teaching');
    set(second, 'Employment', 'Part time');
    set(first, 'Email', 'meena.k@example.com');
    set(second, 'Email', 'ravi.s@example.com');
  }
  return [first, second];
}

const fileBase = (group: UploadGroup) => (group === 'students' ? 'students-bulk-upload-sample' : 'staff-bulk-upload-sample');

/** What the drop-downs offer — gender, type, employment, and the college's own degrees, department codes, sections and years. */
function choices(group: UploadGroup, s?: Structure | null) {
  const degrees = (s?.degrees ?? []).filter((d) => s?.departments.some((x) => x.degreeId === d.id)).map((d) => d.shortName);
  const live = (s?.batches ?? []).filter((b) => b.status !== 'GRADUATED');
  const sections = [...new Set((s?.sections ?? []).filter((x) => live.some((b) => b.id === x.batchId)).map((x) => x.name))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const year = s?.now.ayStart ?? new Date().getFullYear();
  return {
    Gender: ['Female', 'Male', 'Other'],
    Type: group === 'staff' ? ['Teaching', 'Non-teaching'] : [],
    Employment: group === 'staff' ? ['Full time', 'Part time'] : [],
    Degree: [...new Set(degrees)],
    Department: [...new Set((s?.departments ?? []).map((d) => d.code))],
    Section: sections,
    'Admission year': group === 'students' ? Array.from({ length: 9 }, (_, i) => String(year + 1 - i)) : [],
  } as Record<string, string[]>;
}

/**
 * The list sheet with Excel's own checks, and the hidden "Lists" sheet its drop-downs read from.
 * `extra` columns (like "What to fix") go after the guide's and aren't checked.
 */
function checkedSheets(group: UploadGroup, guide: ColumnGuide[], rows: Array<Array<string | number | null | undefined>>, s?: Structure | null, extra: string[] = []): Sheet[] {
  const lists = choices(group, s);
  const names = Object.keys(lists).filter((k) => lists[k]!.length);
  const listSheet: Sheet = {
    name: 'Lists',
    hidden: true,
    columns: names,
    // Years as numbers, so a typed 2026 matches the drop-down.
    rows: Array.from({ length: Math.max(0, ...names.map((k) => lists[k]!.length)) }, (_, i) =>
      names.map((k) => (k === 'Admission year' && lists[k]![i] ? Number(lists[k]![i]) : (lists[k]![i] ?? ''))),
    ),
  };
  const refOf = (k: string) => {
    const i = names.indexOf(k);
    if (i < 0) return undefined;
    const c = String.fromCharCode(65 + i);
    return `Lists!$${c}$2:$${c}$${lists[k]!.length + 1}`;
  };
  const validations: Validation[] = [];
  const highlights: Highlight[] = [];
  const unique = (what: string) => `Each ${what} appears once in the list — this one is already there`;
  guide.forEach((c, col) => {
    const need = c.required ? 'Required' : 'Optional';
    const tip = (t: string): [string, string] => [c.label, `${need} · ${t}`];
    switch (c.label) {
      case 'Roll number':
        validations.push({
          col,
          custom: 'AND(LEN(TRIM({c}))>=3,COUNTIF({col},{c})=1)',
          tip: tip('letters and digits, each one once'),
          error: ['Check the roll number', `${unique('roll number')} (or it’s too short)`],
        });
        highlights.push({ col, duplicates: true });
        break;
      case 'Employee ID':
        validations.push({ col, custom: 'COUNTIF({col},{c})=1', tip: tip('each one once'), error: ['Check the employee ID', unique('employee ID')] });
        highlights.push({ col, duplicates: true });
        break;
      case 'Student name':
      case 'Name':
        validations.push({ col, custom: 'LEN(TRIM({c}))>=2', tip: tip('full name as in college records'), error: ['Check the name', 'Type the full name'] });
        break;
      case 'Initial':
        validations.push({ col, custom: 'LEN(TRIM({c}))<=5', tip: tip('family / father’s initial'), error: ['Check the initial', 'Keep it short — like R or K.S.'] });
        break;
      case 'Email':
        validations.push({
          col,
          custom: 'AND(ISNUMBER(SEARCH("@",{c})),ISNUMBER(SEARCH(".",{c},SEARCH("@",{c}))),ISERROR(SEARCH(" ",TRIM({c}))),COUNTIF({col},{c})=1)',
          tip: tip('they sign in with it — one per person'),
          error: ['Check the email', 'Type a full email like name@college.edu.in — each one once in the list'],
        });
        highlights.push({ col, duplicates: true });
        // Already wrong when the file opens (a list sent back to fix): red too — typing checks only run on edit.
        highlights.push({ col, formula: 'AND(LEN(TRIM({c}))>0,NOT(AND(ISNUMBER(SEARCH("@",{c})),ISNUMBER(SEARCH(".",{c},SEARCH("@",{c}))))))' });
        break;
      case 'Mobile':
        validations.push({
          col,
          custom: 'AND(LEN(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE({c}," ",""),"-",""),"+91",""))=10,ISNUMBER(--SUBSTITUTE(SUBSTITUTE(SUBSTITUTE({c}," ",""),"-",""),"+91","")))',
          tip: tip('10-digit mobile number'),
          error: ['Check the mobile', 'Type a 10-digit mobile number, like 98400 11111'],
        });
        highlights.push({ col, formula: 'AND(LEN(TRIM({c}))>0,LEN(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE({c}," ",""),"-",""),"+91",""))<>10)' });
        break;
      case 'Designation':
        validations.push({ col, tip: tip(c.what) });
        break;
      default: {
        const ref = refOf(c.label);
        if (ref)
          validations.push({
            col,
            ref,
            soft: c.label === 'Section' || c.label === 'Admission year',
            tip: tip(`pick from the list — ${c.what}`),
            error: [
              `Check the ${c.label.toLowerCase()}`,
              c.label === 'Section' || c.label === 'Admission year'
                ? 'Not one of the usual values — keep it only if it’s right'
                : ['Gender', 'Type', 'Employment'].includes(c.label)
                  ? 'Pick one from the drop-down'
                  : 'Pick one from the drop-down — it comes from Academic structure',
            ],
          });
      }
    }
    // A required cell left empty in a row that has something in it turns red.
    if (c.required) highlights.push({ col, formula: 'AND(COUNTA({row})>0,LEN(TRIM({c}))=0)' });
  });
  const required = guide.map((c, i) => (c.required ? i : -1)).filter((i) => i >= 0);
  const main: Sheet = { name: group === 'students' ? 'Students' : 'Staff', columns: [...guide.map((c) => c.label), ...extra], rows, validations, highlights, required };
  return [main, ...(names.length ? [listSheet] : [])];
}

const HOW_CHECKS: Array<Array<string>> = [
  ['Green headings', '', 'Must be filled — the cell turns red if it’s left empty in a row you’ve started', ''],
  ['Drop-downs', '', 'Gender, Type, Employment, Degree, Department, Section and Admission year — pick from the list (your college’s own codes)', ''],
  ['Checks', '', 'Email, roll number / employee ID and mobile are checked as you type; a value used twice turns red', ''],
];

export function downloadExcelSample(group: UploadGroup, s?: Structure | null, domain?: string | null) {
  downloadXlsx(`${fileBase(group)}.xlsx`, sampleWorkbook(group, s, domain));
}

/** The Excel sample's sheets: the list (with its checks), How to fill, Codes and the hidden Lists. */
export function sampleWorkbook(group: UploadGroup, s?: Structure | null, domain?: string | null): Sheet[] {
  const guide = columnGuide(group, s, domain);
  const [main, lists] = checkedSheets(group, guide, examples(group, guide), s);
  const sheets: Sheet[] = [
    main!,
    {
      name: 'How to fill',
      columns: ['Column', 'Needed', 'What to put', 'Example'],
      rows: [
        ...guide.map((c) => [c.label, c.required ? 'Required' : 'Optional', c.what, c.example]),
        [],
        ['One row per person', '', 'Keep the column names in the first row as they are', ''],
        ['Example rows', '', 'Rows with an example.com email are left out — type your list over them', ''],
        ...HOW_CHECKS,
      ],
    },
  ];
  if (s?.departments.length) {
    const degreeOf = (id: string) => s.degrees.find((d) => d.id === id);
    sheets.push({
      name: 'Codes',
      columns: ['Degree', 'Department code', 'Department', ...(group === 'students' ? ['Sections by batch'] : [])],
      rows: s.departments.map((d) => {
        const secs = s.batches
          .filter((b) => b.degreeId === d.degreeId && b.status !== 'GRADUATED')
          .sort((a, b) => b.admissionYear - a.admissionYear)
          .map((b) => {
            const names = s.sections.filter((x) => x.departmentId === d.id && x.batchId === b.id).map((x) => x.name);
            return names.length ? `${b.admissionYear} intake: ${[...new Set(names)].sort().join(', ')}` : '';
          })
          .filter(Boolean);
        return [degreeOf(d.degreeId)?.shortName ?? '', d.code, d.name, ...(group === 'students' ? [secs.join(' · ') || 'No sections yet'] : [])];
      }),
    });
  }
  if (lists) sheets.push(lists);
  return sheets;
}

/**
 * The uploaded people back as an Excel file in the sample's columns, with the same checks and drop-downs —
 * to fill in columns the file didn't have, or fix rows, and upload it again. `note` adds a last column (what to fix).
 */
export function downloadPeopleList(file: string, group: UploadGroup, rows: Array<Record<string, string>>, s?: Structure | null, domain?: string | null, note?: string) {
  downloadXlsx(file, peopleListWorkbook(group, rows, s, domain, note));
}

/** The sheets of a people list (rows by column name) with the sample's checks — for a download or a file made ahead. */
export function peopleListWorkbook(group: UploadGroup, rows: Array<Record<string, string | number>>, s?: Structure | null, domain?: string | null, note?: string): Sheet[] {
  const guide = columnGuide(group, s, domain);
  const extra = note ? [note] : [];
  const [main, lists] = checkedSheets(
    group,
    guide,
    rows.map((r) => [...guide.map((c) => r[c.label] ?? ''), ...extra.map((x) => r[x] ?? '')]),
    s,
    extra,
  );
  return [
    main!,
    {
      name: 'How to fill',
      columns: ['Column', 'Needed', 'What to put', 'Example'],
      rows: [...guide.map((c) => [c.label, c.required ? 'Required' : 'Optional', c.what, c.example]), [], ...HOW_CHECKS],
    },
    ...(lists ? [lists] : []),
  ];
}

export function downloadCsvSample(group: UploadGroup, s?: Structure | null, domain?: string | null) {
  const guide = columnGuide(group, s, domain);
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const text = [guide.map((c) => c.label), ...examples(group, guide)].map((r) => r.map(esc).join(',')).join('\n');
  save(new Blob([`﻿${text}\n`], { type: 'text/csv;charset=utf-8' }), `${fileBase(group)}.csv`);
}

// The built-in PDF fonts cover Latin-1 only.
const pdfText = (v: string) =>
  v
    .replace(/[–—]/g, '-')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/·/g, '|')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

/** The layout a PDF list must follow: title and notes above, then one table — column names in the first row. */
export async function downloadPdfSample(group: UploadGroup, college: string, s?: Structure | null, domain?: string | null) {
  const guide = columnGuide(group, s, domain);
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const M = 36;
  const W = doc.internal.pageSize.getWidth();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(23, 24, 27);
  doc.text(pdfText(group === 'students' ? 'Students - bulk upload sample' : 'Staff - bulk upload sample'), M, M + 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(107, 111, 118);
  const notes = [
    college,
    'A PDF list uploads when it has one table like the one below: the column names in its first row, one person per row. Titles and notes above the table are ignored.',
    `Required: ${guide
      .filter((c) => c.required)
      .map((c) => c.label)
      .join(', ')}.`,
    ...guide.filter((c) => ['Degree', 'Department', 'Type', 'Employment'].includes(c.label)).map((c) => `${c.label}: ${c.what}${/[.…]$/.test(c.what) ? '' : '.'}`),
    'Rows with an example.com email are left out. A scanned PDF can’t be read — export it from the system that made it, or use the Excel sample.',
  ];
  let y = M + 28;
  for (const line of notes) {
    const wrapped = doc.splitTextToSize(pdfText(line), W - 2 * M) as string[];
    doc.text(wrapped, M, y);
    y += wrapped.length * 12 + 2;
  }
  autoTable(doc, {
    startY: y + 8,
    head: [guide.map((c) => pdfText(c.label))],
    body: examples(group, guide).map((r) => r.map(pdfText)),
    margin: { left: M, right: M },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 5, lineColor: [226, 224, 219], lineWidth: 0.4, textColor: [23, 24, 27], overflow: 'linebreak' },
    headStyles: { fillColor: [242, 241, 238], textColor: [23, 24, 27], fontStyle: 'bold' },
    theme: 'grid',
  });
  save(doc.output('blob'), `${fileBase(group)}.pdf`);
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
