/**
 * "Hall support staff" — a role template for cleaners, electricians, AC and security staff. It grants nothing: being on
 * a hall's team is what gives them My duties (manifest extraPermissions), so they see only their hall tasks. A college
 * starts with College Admin only — it makes this role itself (Roles & access) when it wants one.
 */

export const SUPPORT_ROLE = {
  key: 'hall_support',
  name: 'Hall support staff',
  description: 'Cleaners, electricians, AC and security staff — they see only their hall duties (once they’re on a hall’s team).',
} as const;
