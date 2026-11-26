/**
 * Company report: one group per company whose lines are its drives; company columns merge down its drives.
 * The column chooser, layout settings, print preview and PDF / Excel builders come from components/reports.
 */
import type { ReportSpec } from '@/components/reports/model';

export const COMPANY_REPORT: ReportSpec = {
  // Keeps the settings people already saved under the old keys (kalvi.companies.report.*).
  id: 'companies',
  filename: 'company-report',
  groupNoun: ['company', 'companies'],
  empty: 'No companies match these filters.',
  nameKey: 'company',
  statusKey: 'status',
  fields: [
    { key: 'sno', label: 'S.No', section: 'Company', level: 'group', num: true, on: true },
    { key: 'company', label: 'Company', section: 'Company', level: 'group', on: true },
    { key: 'industry', label: 'Industry', section: 'Company', level: 'group', on: true },
    { key: 'created', label: 'Created year', section: 'Company', level: 'group' },
    { key: 'contact', label: 'Primary contact', section: 'Company', level: 'group' },
    { key: 'email', label: 'Email', section: 'Company', level: 'group' },
    { key: 'mobile', label: 'Mobile', section: 'Company', level: 'group' },
    { key: 'location', label: 'Location', section: 'Company', level: 'group' },
    { key: 'drive', label: 'Drive', section: 'Drive', level: 'line', on: true },
    { key: 'code', label: 'Drive code', section: 'Drive', level: 'line' },
    { key: 'typeMode', label: 'Type · Mode', section: 'Drive', level: 'line' },
    { key: 'date', label: 'Date', section: 'Drive', level: 'line', on: true },
    { key: 'status', label: 'Status', section: 'Drive', level: 'line', on: true },
    { key: 'invited', label: 'Invited', section: 'Students', level: 'group', num: true, on: true },
    { key: 'attended', label: 'Attended', section: 'Students', level: 'group', num: true, on: true },
    { key: 'placed', label: 'Placed', section: 'Students', level: 'group', num: true, on: true },
    { key: 'offers', label: 'Offers', section: 'Students', level: 'group', num: true, on: true },
    { key: 'rate', label: 'Placed % of attended', section: 'Students', level: 'group', num: true },
  ],
  layout: { title: 'Company report', signatory: 'Placement Officer' },
  lineNoun: ['drive', 'drives'],
};
