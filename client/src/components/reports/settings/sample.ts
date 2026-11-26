/** A small made-up report (three departments, two pages) that the Report settings preview draws. */
import { fmt } from '@/lib/format';
import type { ReportData, ReportSpec } from '../model';

export const SAMPLE_SPEC: ReportSpec = {
  id: 'report-settings-sample',
  filename: 'sample-report',
  groupNoun: ['department', 'departments'],
  lineNoun: ['student', 'students'],
  empty: 'No rows.',
  nameKey: 'department',
  statusKey: 'outcome',
  layout: { title: 'Placement results report', signatory: 'Placement Officer' },
  fields: [
    { key: 'sno', label: 'S.No', section: 'Student', level: 'line', num: true, on: true },
    { key: 'department', label: 'Department', section: 'Group', level: 'group', on: true },
    { key: 'roll', label: 'Roll no.', section: 'Student', level: 'line', on: true },
    { key: 'name', label: 'Student name', section: 'Student', level: 'line', on: true },
    { key: 'batch', label: 'Batch', section: 'Academic', level: 'line', on: true },
    { key: 'section', label: 'Section', section: 'Academic', level: 'line', on: true },
    { key: 'company', label: 'Company', section: 'Placement', level: 'line', on: true },
    { key: 'outcome', label: 'Final outcome', section: 'Placement', level: 'line', on: true },
  ],
};

const NAMES = ['Aishwarya K.', 'Arjun M.', 'Bhavana S.', 'Dinesh R.', 'Gayathri P.', 'Harish V.', 'Janani T.', 'Karthikeyan B.', 'Lakshmi N.', 'Manoj A.', 'Nandhini G.', 'Pradeep D.', 'Ramya C.', 'Sanjay J.', 'Swathi M.', 'Tharun K.', 'Vaishnavi R.', 'Vignesh S.', 'Yamini P.', 'Abinaya D.', 'Gokul T.', 'Keerthana V.', 'Naveen B.', 'Pooja A.', 'Rahul N.', 'Shruthi G.', 'Surya M.', 'Varsha K.'];
const COMPANIES = ['Acme Software', 'Zoho', 'Infosys', 'L&T Technology'];
const OUTCOMES: Array<[string, string]> = [['FINAL_SELECTED', 'Final selected'], ['IN_PROGRESS', 'In progress'], ['NOT_SELECTED', 'Not selected']];
const GROUPS: Array<[string, string, number]> = [['B.E. · CSE', 'CS', 12], ['B.E. · ECE', 'EC', 8], ['B.Tech · IT', 'IT', 8]];

export function sampleData(college: { name: string; initials: string; brandColor: string; code: string }): ReportData {
  let n = 0;
  let i = 0;
  const groups = GROUPS.map(([dept, code, count]) => ({
    key: dept,
    head: { department: dept },
    lines: Array.from({ length: count }, (_, k) => {
      const [status, label] = OUTCOMES[(i + k) % 3]!;
      const line = { sno: ++n, roll: `23${code}${String(201 + k).padStart(3, '0')}`, name: NAMES[i % NAMES.length]!, batch: '2023–2027', section: 'ABC'[k % 3]!, company: COMPANIES[i % COMPANIES.length]!, outcome: label, _status: status };
      i++;
      return line;
    }),
  }));
  const count = (s: string) => groups.flatMap((g) => g.lines).filter((l) => l._status === s).length;
  return {
    title: 'Placement results report',
    filters: 'Batch 2023–2027 · All departments · Any final outcome',
    counts: `${n} students · ${groups.length} departments`,
    generated: fmt.dayTime(new Date()),
    college: { ...college, meta: 'Placement cell · AY 2026–27' },
    summary: [['Students', n], ['Final selected', count('FINAL_SELECTED')], ['In progress', count('IN_PROGRESS')], ['Not selected', count('NOT_SELECTED')]],
    groups,
  };
}
