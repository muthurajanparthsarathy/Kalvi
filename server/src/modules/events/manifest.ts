import { stubManifest } from '../../core/modules/stub.js';

export const manifest = stubManifest({
  key: 'events',
  name: 'Events',
  shortName: 'Events',
  description: 'Events, registrations, certificates',
  color: '#A0436F',
  icon: 'M4 22V4h13l-2 4 2 4H4',
  pricing: { model: 'FLAT', unitPrice: 25000, unitLabel: 'flat', label: 'Flat / year' },
  sortOrder: 40,
  resources: [
    { key: 'events', label: 'Events', hint: 'Plan, publish, run', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'] },
    { key: 'registrations', label: 'Registrations', hint: 'Attendees and certificates', actions: ['view', 'create', 'edit', 'export'] },
  ],
  roleTemplates: [
    {
      key: 'event_coordinator',
      name: 'Event Coordinator',
      group: 'Waiting for a module',
      description: 'Plans and runs department events.',
      scope: 'DEPARTMENT',
      system: true,
      grants: { events: ['view', 'create', 'edit', 'delete'], registrations: ['view', 'create', 'edit', 'export'] },
    },
    { key: 'principal', grants: { events: ['view', 'approve', 'export'], registrations: ['view', 'export'] } },
    { key: 'student', grants: { events: ['view'], registrations: ['view', 'create'] } },
  ],
});
