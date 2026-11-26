import type { Completion, RegWindow } from './placementHub';
/** Placement participation types (client). */
export type PStatus = 'NOT_DECIDED' | 'INTERESTED' | 'NOT_INTERESTED' | 'REGISTERED' | 'VERIFIED' | 'APPROVED';
export type Reason = 'HIGHER_STUDIES' | 'GOVT_EXAM' | 'ENTREPRENEURSHIP' | 'ALREADY_EMPLOYED' | 'GOING_ABROAD' | 'PERSONAL' | 'OTHER';

export const REASONS: Array<[Reason, string]> = [
  ['HIGHER_STUDIES', 'Higher studies'],
  ['GOVT_EXAM', 'Government exam preparation'],
  ['ENTREPRENEURSHIP', 'Entrepreneurship / family business'],
  ['ALREADY_EMPLOYED', 'Already employed'],
  ['GOING_ABROAD', 'Going abroad'],
  ['PERSONAL', 'Personal reason'],
  ['OTHER', 'Other'],
];

export const STATUS_COLOR: Record<PStatus, string> = {
  NOT_DECIDED: '#D3D1CB',
  INTERESTED: '#ECCDB6',
  REGISTERED: '#DEAE8B',
  VERIFIED: '#CC8A5C',
  APPROVED: '#B5602A',
  NOT_INTERESTED: '#6B6F76',
};
export const STATUS_LABEL: Record<PStatus, string> = { NOT_DECIDED: 'Not decided', INTERESTED: 'Interested', NOT_INTERESTED: 'Not interested', REGISTERED: 'Registered', VERIFIED: 'Verified', APPROVED: 'Approved' };

export type TokenInfo = {
  state: 'valid' | 'expired' | 'answered' | 'invalid';
  college?: { name: string; shortName: string; brandColor: string };
  season?: { name: string; closesAt: string };
  student?: { name: string; roll: string | null; batch: string; hasAccount: boolean };
  status?: PStatus;
  statusLabel?: string;
  reason?: string | null;
  respondedAt?: string | null;
  source?: string | null;
};

export type MyPlacement = {
  season: { name: string; opensAt: string; closesAt: string; open: boolean } | null;
  student: { alternateEmail: string; name: string; roll: string | null; programme: string; degreeName?: string; departmentName?: string; section: string | null; batch: string | null; email: string };
  participation: null | {
    id: string;
    status: PStatus;
    label: string;
    step: number;
    reason: string | null;
    reasonCode: Reason | null;
    note: string | null;
    respondedAt: string | null;
    source: string | null;
    optedOut: boolean;
    pendingRequest: { to: PStatus; at: string } | null;
    history: Array<{ id: string; type: string; label: string; meta: string; at: string }>;
    /** From the Placement → Registration permission. */
    registrationAccess?: { view: boolean; edit: boolean };
    /** Registration window set by the placement cell — start / edit only while it's open. */
    registrationWindow?: RegWindow & { open: boolean; reason: string | null };
    completion?: Completion;
    registration: null | { cgpa: string; activeBacklogs: number; tenthPct: string; twelfthPct: string; preferredLocations: string[]; linkedin: string; portfolio: string; resumeName: string | null; hasResume: boolean; confirmedAt: string | null; reviewStatus: 'DRAFT' | 'PENDING_VERIFICATION' | 'CHANGES_REQUIRED' | 'VERIFIED' | 'APPROVED'; reviewNote: string | null };
  };
  stillActive: Array<{ key: string; name: string; color: string; icon: string }>;
  drives: Array<{ id: string; company: string; date: string; status: string; applied: number; opensAt: string | null }>;
};
