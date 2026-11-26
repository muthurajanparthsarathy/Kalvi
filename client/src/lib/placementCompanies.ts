/** Placement → Companies (client types). Every drive belongs to a company. */
import type { DriveRow } from './placementDrives';
import { newUid } from './placementHub';

/** One contact person — a company can have several; exactly one is primary. */
export type CompanyContact = { uid: string; name: string; designation: string; primaryEmail: string; primaryPhone: string; secondaryEmail: string; secondaryPhone: string; isPrimary: boolean };

export type CompanyFields = {
  name: string;
  about: string;
  /** From Settings → Dynamic fields → Industries, or custom names. */
  industries: string[];
  website: string;
  contacts: CompanyContact[];
  addressLine: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
};

/** contactName / primaryEmail / … mirror the primary contact (lists, drive form). */
export type Company = CompanyFields & {
  id: string;
  logoUrl: string | null;
  logoName: string | null;
  /** Comma-joined industries. */
  industry: string;
  contactName: string;
  primaryEmail: string;
  primaryPhone: string;
  secondaryEmail: string;
  secondaryPhone: string;
  createdAt: string;
  updatedAt: string;
};

export type CompanyRow = Company & { contactsCount: number; drives: number; lastDrive: string | null; upcoming: number; invited: number; attended: number; placed: number; offers: number };
export type CompanyList = { items: CompanyRow[]; can: { create: boolean; edit: boolean; delete: boolean; addDrive: boolean } };

export type CompanyDetail = Company & {
  stats: { drives: number; invited: number; attended: number; placed: number; offers: number };
  drives: Array<DriveRow & { invited: number; attended: number; selected: number }>;
  placed: Array<{ userId: string; name: string; roll: string; degree: string; department: string; section: string; batch: string; driveId: string; role: string; date: string }>;
  can: { edit: boolean; delete: boolean; addDrive: boolean };
};

export type CompanyOption = { id: string; name: string; about: string; industry: string; industries: string[]; website: string; contactName: string; primaryEmail: string; primaryPhone: string; city: string; logoUrl: string | null; createdAt: string };

export const emptyContact = (isPrimary = false): CompanyContact => ({ uid: newUid(), name: '', designation: '', primaryEmail: '', primaryPhone: '', secondaryEmail: '', secondaryPhone: '', isPrimary });

export const emptyCompany = (): CompanyFields => ({ name: '', about: '', industries: [], website: '', contacts: [emptyContact(true)], addressLine: '', city: '', state: '', pincode: '', country: 'India' });

export const addressOf = (c: Pick<CompanyFields, 'addressLine' | 'city' | 'state' | 'pincode' | 'country'>) => [c.addressLine, c.city, [c.state, c.pincode].filter(Boolean).join(' '), c.country].filter(Boolean).join(', ');
