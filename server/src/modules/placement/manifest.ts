import { z } from 'zod';
import type { ModuleManifest } from '../../core/modules/types.js';
import { placementHooks, placementJobs } from './hooks.js';
import { placementInsights } from './insights.js';
import { placementPublicRouter, placementRouter } from './routes.js';
import { placementSearch, placementWidgets } from './widgets.js';

export const PLACEMENT_SETTINGS = z.object({
  windowDays: z.number().int().min(3).max(90).default(45),
  reminderDays: z.array(z.number().int().min(1).max(60)).default([3, 7]),
  reminderBeforeClose: z.number().int().min(0).max(14).default(2),
  requireVerification: z.boolean().default(true),
  inviteExpiryDays: z.number().int().min(1).max(120).default(45),
});
export type PlacementSettings = z.infer<typeof PLACEMENT_SETTINGS>;

export const manifest: ModuleManifest = {
  key: 'placement',
  name: 'Placement',
  shortName: 'Placement',
  description: 'Drives, eligibility, applications, offers',
  color: '#B5602A',
  icon: 'M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  built: true,
  pricing: { model: 'PER_STUDENT', unitPrice: 60, unitLabel: 'student', label: 'Per student / year' },
  sortOrder: 10,
  resources: [
    { key: 'companies', label: 'Companies', hint: 'Recruiting companies — details, logo, contacts, address', actions: ['view', 'create', 'edit', 'delete'] },
    { key: 'drives', label: 'Drives', hint: 'Schedules, eligibility, invitations', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'] },
    { key: 'participation', label: 'Participation', hint: 'Interest, registration, verification', actions: ['view', 'edit', 'approve', 'export'] },
    { key: 'registration', label: 'Registration', hint: 'Students’ registration details · Approve = PC.Confirmation', actions: ['view', 'create', 'edit', 'delete', 'approve'] },
    { key: 'reasons', label: 'Participation reasons', hint: 'Why students opted out — sensitive', actions: ['view', 'export'] },
    { key: 'applications', label: 'Applications & rounds', hint: 'Shortlists and results', actions: ['view', 'create', 'edit', 'approve', 'export'] },
    { key: 'offers', label: 'Offers', hint: 'Offer letters and acceptance', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'] },
    { key: 'reports', label: 'Reports', hint: 'Student, company, summary and strong / weak reports · Export = PDF, Excel, print', actions: ['view', 'export'] },
    {
      key: 'people',
      label: 'People',
      hint: 'This season’s students and the Placement staff · Create = add with a Placement role · Approve = make active / inactive · Delete = take off Placement (the account stays) · Edit and Delete reach only them',
      actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
    },
    // No role template grants this: College Admin has it, anyone else only when the admin gives it.
    { key: 'reviewers', label: 'DPC & PC reviewers', hint: 'Who verifies (DPC) and who confirms (PC) registrations, for which classes · Edit = add, change, remove', actions: ['view', 'edit'] },
  ],
  widgets: [
    { id: 'placement.tasks', title: 'Placement tasks', permission: 'placement.participation.view', kind: 'task', order: 10 },
    { id: 'placement.metrics', title: 'Placement', permission: 'placement.participation.view', kind: 'metric', order: 10 },
    { id: 'placement.section', title: 'Placement', permission: 'placement.participation.view', kind: 'section', order: 10 },
    { id: 'placement.agenda', title: 'Drives and deadlines', permission: 'placement.drives.view', kind: 'agenda', order: 10 },
  ],
  participationStates: [
    { key: 'NOT_DECIDED', label: 'Not decided', color: '#D3D1CB' },
    { key: 'INTERESTED', label: 'Interested', color: '#ECCDB6' },
    { key: 'NOT_INTERESTED', label: 'Not interested', color: '#6B6F76', optedOut: true },
    { key: 'REGISTERED', label: 'Registered', color: '#DEAE8B' },
    { key: 'VERIFIED', label: 'Verified', color: '#CC8A5C' },
    { key: 'APPROVED', label: 'Approved', color: '#B5602A' },
  ],
  terminologyKeys: ['label.student', 'label.batch', 'label.department', 'label.section', 'label.hod', 'label.placement_officer', 'label.placement_coordinator', 'label.drive'],
  settingsSchema: PLACEMENT_SETTINGS,
  defaultSettings: PLACEMENT_SETTINGS.parse({}),
  notificationEvents: [
    { key: 'placement.invitation', label: 'Participation invitation', audience: 'Eligible students', channels: ['email', 'in_app'] },
    { key: 'placement.reminder', label: 'Participation reminder', audience: 'Students who have not decided', channels: ['email', 'in_app'] },
    { key: 'placement.status_changed', label: 'Participation changed', audience: 'Student', channels: ['email', 'in_app'] },
    { key: 'placement.preference_request', label: 'Preference change request', audience: 'Placement Officer', channels: ['in_app'] },
    { key: 'placement.verify_needed', label: 'Verification needed', audience: 'HOD and coordinators', channels: ['in_app'] },
    { key: 'placement.drive_invitation', label: 'Drive invitation', audience: 'Eligible students', channels: ['email', 'in_app'] },
    { key: 'placement.drive_update', label: 'Drive approval, schedule and results', audience: 'Drive candidates', channels: ['email', 'in_app'] },
  ],
  nav: [
    { label: 'My placement', href: '/me/placement', permission: 'placement.participation.view', audience: 'student' },
    { label: 'Overview', href: '/placement', permission: 'placement.participation.view' },
    // Charts of the drives and the students — one, several or all.
    { label: 'Analytics', href: '/placement/analytics', permission: 'placement.reports.view' },
    // The students' coding profiles alone: a dashboard and a report.
    { label: 'Coding platforms', href: '/placement/coding', permission: 'placement.reports.view' },
    { label: 'Participation', href: '/placement/participation', permission: 'placement.participation.view' },
    { label: 'Registrations', href: '/placement/registrations', permission: 'placement.registration.view' },
    { label: 'Companies', href: '/placement/companies', permission: 'placement.companies.view' },
    { label: 'Drives', href: '/placement/drives', permission: 'placement.drives.view', audience: 'all' },
    { label: 'People', href: '/placement/people', permission: 'placement.people.view' },
    { label: 'Skill gap', href: '/placement/skills', permission: 'placement.reports.view' },
    { label: 'Reports', href: '/placement/reports', permission: 'placement.reports.view' },
  ],
  // The People page used to open with Participation view: staff roles holding it keep the page.
  seedPermissions: { 'placement.people.view': 'placement.participation.view' },
  roleTemplates: [
    { key: 'principal', grants: { companies: ['view'], drives: ['view', 'export'], participation: ['view', 'export'], registration: ['view'], reasons: ['view'], applications: ['view', 'export'], offers: ['view', 'approve', 'export'], reports: ['view', 'export'], people: ['view', 'export'] } },
    { key: 'hod', grants: { companies: ['view'], drives: ['view'], participation: ['view', 'approve'], registration: ['view', 'edit'], reasons: ['view'], applications: ['view'], offers: ['view'], reports: ['view', 'export'], people: ['view'] } },
    { key: 'student', grants: { drives: ['view'], participation: ['view', 'edit'], registration: ['view', 'edit'], applications: ['view', 'create'], offers: ['view'] } },
    {
      key: 'placement_officer',
      name: 'Placement Officer',
      group: 'Placement',
      description: 'Runs placements end to end for the whole college.',
      scope: 'COLLEGE',
      system: true,
      grants: {
        companies: ['view', 'create', 'edit', 'delete'],
        drives: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
        participation: ['view', 'edit', 'approve', 'export'],
        registration: ['view', 'create', 'edit', 'delete', 'approve'],
        reasons: ['view', 'export'],
        applications: ['view', 'create', 'edit', 'approve', 'export'],
        offers: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
        reports: ['view', 'export'],
        people: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
      },
    },
    {
      key: 'placement_coordinator',
      name: 'Placement Coordinator',
      group: 'Placement',
      description: 'A faculty member per department who helps the Placement Officer verify and follow up.',
      scope: 'DEPARTMENT',
      system: false,
      grants: { companies: ['view'], drives: ['view'], participation: ['view', 'edit', 'approve'], registration: ['view', 'edit', 'approve'], applications: ['view', 'edit'], offers: ['view'], reports: ['view', 'export'], people: ['view'] },
    },
  ],
  hooks: placementHooks,
  jobs: placementJobs,
  schedules: [
    { cron: '*/15 * * * *', type: 'placement.reminders.scan' },
    // Coding analytics: a few stale profiles at a time, so each student refreshes about daily.
    { cron: '7,22,37,52 * * * *', type: 'placement.coding.scan' },
  ],
  widgetProviders: placementWidgets,
  search: placementSearch,
  platformInsights: placementInsights,
  router: placementRouter,
  publicRouter: { path: 'p', router: placementPublicRouter },
};
