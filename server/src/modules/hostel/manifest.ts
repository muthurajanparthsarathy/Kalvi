import { stubManifest } from '../../core/modules/stub.js';

export const manifest = stubManifest({
  key: 'hostel',
  name: 'Hostel',
  shortName: 'Hostel',
  description: 'Rooms, allotment, outpass',
  color: '#5D7A2E',
  icon: 'M2 20V8M2 14h20v6M22 20v-6a3 3 0 0 0-3-3H10v3',
  pricing: { model: 'PER_RESIDENT', unitPrice: 45, unitLabel: 'resident', label: 'Per resident / year' },
  sortOrder: 60,
  resources: [
    { key: 'rooms', label: 'Rooms & allotment', hint: 'Blocks, rooms, residents', actions: ['view', 'create', 'edit', 'delete', 'export'] },
    { key: 'outpass', label: 'Outpass & attendance', hint: 'Requests and roll call', actions: ['view', 'create', 'edit', 'approve', 'export'] },
  ],
  roleTemplates: [
    {
      key: 'hostel_warden',
      name: 'Hostel Warden',
      group: 'Waiting for a module',
      description: 'Manages rooms, attendance and outpasses.',
      scope: 'COLLEGE',
      system: true,
      grants: { rooms: ['view', 'create', 'edit', 'delete', 'export'], outpass: ['view', 'create', 'edit', 'approve', 'export'] },
    },
    { key: 'student', grants: { outpass: ['view', 'create'] } },
  ],
});
