/**
 * Placement Hub catalogs — the dropdown lists and rules the requirements leave to the institution.
 * One place to change them; the client reads them from GET /api/placement/catalog.
 */
export const CATALOG = {
  /** Derived from GPA + marksheet (profile.semesterStatus) — shown, never chosen. */
  semesterStatuses: ['Result awaited', 'Marks received', 'Marksheet received', 'GPA & marksheet received'],
  softSkills: ['Communication', 'Teamwork', 'Leadership', 'Problem Solving', 'Time Management', 'Adaptability', 'Critical Thinking', 'Creativity', 'Presentation', 'Negotiation'],
  assessmentPlatforms: ['AMCAT', 'CoCubes', 'eLitmus', 'Mettl', 'TCS NQT', 'Wheebox', 'HirePro'],
  codingPlatforms: ['HackerRank', 'LeetCode', 'CodeChef', 'HackerEarth', 'Codeforces', 'Codewars', 'GeeksforGeeks'],
  achievementTypes: ['Hackathon', 'Coding Contest', 'Paper Presentation', 'Symposium', 'Sports', 'Cultural', 'Award / Recognition', 'Other'],
  driveModes: ['Online', 'Offline', 'Hybrid'],
  driveTypes: ['Full-time', 'Internship', 'Internship + PPO', 'Contract'],
  roundModes: ['Online', 'Offline (On campus)', 'Offline (Company premises)'],
  rangeOps: [
    { value: 'gte', symbol: '≥', label: 'Greater than or equal', start: true, end: false },
    { value: 'lte', symbol: '≤', label: 'Less than or equal', start: false, end: true },
    { value: 'between', symbol: '↔', label: 'Between', start: true, end: true },
    { value: 'eq', symbol: '=', label: 'Equal to', start: true, end: false },
  ],
  scoreOps: [
    { value: 'gte', label: '≥' },
    { value: 'gt', label: '>' },
    { value: 'eq', label: '=' },
    { value: 'lte', label: '≤' },
  ],
  /** GPA scale and how Overall CGPA is derived (institution-configurable). */
  gpaScale: 10,
  cgpaMethod: 'Mean of semester GPAs',
  /** A rejected registration stays open this many days for the student to correct and resubmit. */
  fixWindowDays: 3,
  upload: { maxMB: 2, types: ['application/pdf', 'image/jpeg', 'image/png'], accept: '.pdf,.jpg,.jpeg,.png', label: 'PDF, JPG or PNG · max 2 MB' },
  resume: { maxMB: 2, types: ['application/pdf'], accept: '.pdf', label: 'PDF only · max 2 MB' },
  jd: { maxMB: 5, types: ['application/pdf'], accept: '.pdf', label: 'PDF only · max 5 MB' },
  logo: { maxMB: 1, types: ['image/png', 'image/jpeg'], accept: '.png,.jpg,.jpeg', label: 'PNG or JPG · max 1 MB' },
} as const;

export type RangeOp = (typeof CATALOG.rangeOps)[number]['value'];
export type ScoreOp = (typeof CATALOG.scoreOps)[number]['value'];
