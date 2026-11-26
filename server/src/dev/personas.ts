/** Dev persona switcher — one account per module group of the Meridian demo (scripts/reset-meridian.ts), resolved by email. */
export const PERSONAS = [
  { key: 'super_admin', label: 'Super Admin', email: 'arun.kumar@kalvi.app', hint: 'Arun Kumar · Platform owner' },
  { key: 'college_admin', label: 'College Admin', email: 'priya.raman@meridian.edu.in', hint: 'Priya Raman · Meridian' },
  // Institution + Hall booking + Placement
  { key: 'principal', label: 'Principal', email: 'raghavan.36@meridian.edu.in', hint: 'Mr. Raghavan C. · Institution, Hall, Placement' },
  { key: 'hod', label: 'HOD', email: 'meena.37@meridian.edu.in', hint: 'Ms. Meena D. · CSE · Institution, Hall, Placement' },
  // Placement only
  { key: 'placement_officer', label: 'Placement Officer', email: 'karthik.13@meridian.edu.in', hint: 'Mr. Karthik R. · Placement only' },
  // Placement + Hall booking
  { key: 'faculty', label: 'Coordinator', email: 'balaji.25@meridian.edu.in', hint: 'Mr. Balaji K. · CSE · Placement + Hall' },
  // Hall booking only
  { key: 'hall_incharge', label: 'Hall Incharge', email: 'senthil.01@meridian.edu.in', hint: 'Mr. Senthil B. · Hall only' },
  { key: 'cleaner', label: 'Housekeeping', email: 'lakshmi.03@meridian.edu.in', hint: 'Ms. Lakshmi D. · Hall duties only' },
  { key: 'student', label: 'Student', email: '23cs001@meridian.edu.in', hint: 'Pavithra B. · 23CS001' },
] as const;
