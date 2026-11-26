import { stubManifest } from '../../core/modules/stub.js';

export const manifest = stubManifest({
  key: 'leave',
  name: 'Leave',
  shortName: 'Leave',
  description: 'Leave and on-duty policies, approvals',
  color: '#2C7A8A',
  icon: 'M3 5h18v16H3zM16 3v4M8 3v4M3 10h18',
  pricing: { model: 'PER_PERSON', unitPrice: 30, unitLabel: 'person', label: 'Per person / year' },
  sortOrder: 30,
  resources: [
    { key: 'requests', label: 'Leave & on-duty requests', hint: 'Apply, approve, cancel', actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'] },
    { key: 'policies', label: 'Policies & balances', hint: 'Leave types, accrual, holidays', actions: ['view', 'create', 'edit', 'delete'] },
  ],
  roleTemplates: [
    { key: 'principal', grants: { requests: ['view', 'approve', 'export'], policies: ['view'] } },
    { key: 'hod', grants: { requests: ['view', 'approve'], policies: ['view'] } },
    { key: 'faculty', grants: { requests: ['view', 'create'], policies: ['view'] } },
    { key: 'staff', grants: { requests: ['view', 'create'], policies: ['view'] } },
    { key: 'student', grants: { requests: ['view', 'create'] } },
  ],
});
