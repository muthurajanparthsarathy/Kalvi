import type { NotInterestedReason, ParticipationStatus, ResponseSource } from '@prisma/client';

export const STATUS_LABEL: Record<ParticipationStatus, string> = {
  NOT_DECIDED: 'Not decided',
  INTERESTED: 'Interested',
  NOT_INTERESTED: 'Not interested',
  REGISTERED: 'Registered',
  VERIFIED: 'Verified',
  APPROVED: 'Approved',
};

/** Funnel step (Not interested sits outside the funnel). */
export const STEP: Record<ParticipationStatus, number> = { NOT_DECIDED: 0, INTERESTED: 1, REGISTERED: 2, VERIFIED: 3, APPROVED: 4, NOT_INTERESTED: -1 };

export const REASON_LABEL: Record<NotInterestedReason, string> = {
  HIGHER_STUDIES: 'Higher studies',
  GOVT_EXAM: 'Government exam preparation',
  ENTREPRENEURSHIP: 'Entrepreneurship / family business',
  ALREADY_EMPLOYED: 'Already employed',
  GOING_ABROAD: 'Going abroad',
  PERSONAL: 'Personal reason',
  OTHER: 'Other',
};

export const REASON_ORDER: NotInterestedReason[] = ['HIGHER_STUDIES', 'GOVT_EXAM', 'GOING_ABROAD', 'ENTREPRENEURSHIP', 'PERSONAL', 'ALREADY_EMPLOYED', 'OTHER'];

export const SOURCE_LABEL: Record<ResponseSource, string> = {
  EMAIL_LINK: 'Email link',
  STUDENT_APP: 'Student app',
  WEB_PORTAL: 'Web portal',
  STAFF_ON_BEHALF: 'Staff on behalf',
  BULK_UPDATE: 'Bulk update',
  SYSTEM: 'System',
};

export const STATUS_COLOR: Record<ParticipationStatus, string> = {
  NOT_DECIDED: '#D3D1CB',
  INTERESTED: '#ECCDB6',
  REGISTERED: '#DEAE8B',
  VERIFIED: '#CC8A5C',
  APPROVED: '#B5602A',
  NOT_INTERESTED: '#6B6F76',
};
