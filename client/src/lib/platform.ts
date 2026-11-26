/** Types for the Super Admin console API. */
/** One module on the platform Overview, across every college (the module reports it: server `platformInsights`). */
export type ModuleInsights = {
  /** Headline numbers; null = nothing to measure yet. */
  stats: Array<{ label: string; value: number | null; format?: 'pct' }>;
  /** One value per day of `Overview.daily`, oldest first. */
  activity: { label: string; unit: [string, string]; points: number[] };
  top: { title: string; kind: 'course' | 'company' | 'hall' | 'item'; unit: [string, string]; rows: Array<{ id: string; name: string; sub: string; value: number; collegeId: string; tag?: string }> } | null;
  /** Columns for "How each college is doing": a number per college id. */
  columns: Array<{ label: string; values: Record<string, number> }>;
};
/** The super admin's dashboard: what is happening inside the colleges, plus the money (information only). */
export type Overview = {
  now: string;
  /** The last 30 days, oldest first: people who signed in per day (YYYY-MM-DD). Module activity is in `modules`. */
  daily: Array<{ date: string; signIns: number }>;
  stages: { total: number; live: number; onboarding: number; draft: number; suspended: number };
  totals: { students: number; staff: number; courses: number; active7: number };
  /** Each college's people and activity; each module adds its own columns (`modules[].insights.columns`). */
  colleges: Array<{ id: string; name: string; code: string; city: string | null; stage: string; stageLabel: string; students: number; staff: number; active7: number; lastSignIn: string | null }>;
  /** Every module, the ones with data first; `insights` is null for a module that has none yet (or `failed`). */
  modules: Array<{ key: string; name: string; shortName: string; icon: string; built: boolean; colleges: number; insights: ModuleInsights | null; failed: boolean }>;
  signIns: Array<{ id: string; at: string; name: string; kind: 'STUDENT' | 'FACULTY' | 'STAFF' | null; collegeId: string | null; college: string }>;
  money: {
    acv: number;
    renewals: Array<{ id: string; name: string; date: string; acv: number; days: number }>;
    trials: Array<{ id: string; name: string; modules: string[]; endsOn: string | null; ended: boolean }>;
  };
};

/** The platform Overview's context (GET /platform/overview/context): what needs a look across colleges, each module's use, licences, the latest changes. */
export type OverviewContext = {
  attention: Array<{ tone: 'danger' | 'warn'; text: string; collegeId: string; college: string; tab: string; action: string; href: string }>;
  moduleUse: Record<string, { active: number; trial: number; trialEnded: number }>;
  licences: { students: number; licensed: number; over: number };
  recent: Array<{ id: string; at: string; who: string; action: string; summary: string; kalvi: boolean; collegeId: string; college: string }>;
};

/** Platform → Subscriptions (GET /platform/subscriptions). */
export type SubscriptionList = {
  items: Array<{
    collegeId: string;
    college: string;
    code: string;
    city: string | null;
    stage: string;
    status: 'ACTIVE' | 'TRIAL' | 'EXPIRED' | 'CANCELLED';
    plan: string;
    cycle: 'ANNUAL' | 'SEMESTER' | 'MONTHLY';
    /** The current term (containing today). */
    startsOn: string;
    termEndsOn: string;
    /** A renewal agreed ahead: the next term, with its own PO. */
    next: { startsOn: string; renewsOn: string; poNumber: string | null } | null;
    /** The renewal — the latest term's last day — and the days to it. */
    renewsOn: string;
    renewsIn: number;
    trialEndsOn: string | null;
    trialEnded: boolean;
    modules: Array<{ key: string; name: string; trial: boolean }>;
    acv: number;
    perInvoice: number;
    invoicesPerYear: number;
    discountPct: number;
    students: number;
    poNumber: string | null;
  }>;
  summary: { acv: number; active: number; trial: number; renewing: number };
};

/** PARTIALLY_PAID and OVERDUE are worked out by the server (issued, something received / past its due date). */
export type InvoiceStatus = 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'VOID' | 'OVERDUE';
export const PAYMENT_MODES = [
  ['NEFT', 'NEFT'],
  ['RTGS', 'RTGS'],
  ['UPI', 'UPI'],
  ['CHEQUE', 'Cheque'],
  ['CASH', 'Cash'],
  ['OTHER', 'Other'],
] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number][0];
export type InvoiceRow = {
  id: string;
  number: string;
  collegeId: string;
  college: string;
  code: string;
  kind: string;
  status: InvoiceStatus;
  issuedOn: string;
  dueOn: string;
  periodStart: string;
  periodEnd: string;
  taxable: number;
  gst: number;
  total: number;
  /** Received so far, TDS deducted by the college, and what is still due (0 once paid or void). */
  paid: number;
  tds: number;
  balance: number;
  paidOn: string | null;
  paymentRef: string | null;
};
/** Platform → Invoices (GET /platform/invoices). */
export type InvoiceList = {
  items: InvoiceRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  summary: { fy: string; invoiced: { amount: number; count: number }; outstanding: { amount: number; count: number }; overdue: { amount: number; count: number }; paid: { amount: number; count: number } };
  dueNow: number;
  /** What Generate would issue now — listed in its confirm. */
  due: Array<{ college: string; kind: string; periodStart: string; periodEnd: string; total: number }>;
  colleges: Array<{ id: string; name: string }>;
  years: string[];
};
/** Kalvi's billing details — the seller on every invoice (GET/PUT /platform/billing-profile). */
export type BillingProfile = {
  name: string;
  address: string;
  state: string;
  gstin: string;
  pan: string;
  email: string;
  bank: { name: string; account: string; ifsc: string };
  prefix: string;
  paymentDays: number;
  sac: string;
  missing: string[];
  updatedAt: string | null;
  updatedBy: string | null;
};
/** One invoice in full (GET /platform/invoices/:id). */
export type InvoiceDetail = InvoiceRow & {
  /** Payments received, oldest first; the last can be undone. */
  payments: Array<{ id: string; amount: number; tds: number; mode: PaymentMode; reference: string | null; paidOn: string; at: string }>;
  lines: Array<{ description: string; sac: string; quantity: number; rate: number; amount: number }>;
  subtotal: number;
  discount: number;
  gstPct: number;
  cgst: number;
  sgst: number;
  igst: number;
  seller: { name: string; address: string; state: string; gstin: string; pan: string; email: string; bank: { name: string; account: string; ifsc: string } };
  buyer: { name: string; code: string; city: string | null; state: string | null; poNumber: string | null };
  voidReason: string | null;
  inWords: string;
  period: string;
};

/** Platform → Support sessions (GET /platform/support/sessions). */
export type SessionRow = { id: string; userId: string; name: string; email: string; role: string | null; collegeId: string | null; college: string; device: string; ip: string | null; signedInAt: string; lastSeenAt: string; expiresAt: string; active: boolean; you: boolean };
export type SessionList = {
  items: SessionRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  summary: { signedIn: number; people: number; colleges: number; today: number };
  colleges: Array<{ id: string; name: string }>;
};

/** Platform → Platform audit (GET /platform/audit): what the Kalvi team did. */
export type AuditRow = { id: string; at: string; who: string; collegeId: string | null; college: string; action: string; summary: string; module: string; ip: string | null };
export type PlatformAuditList = {
  items: Array<AuditRow & { before: unknown; after: unknown }>;
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  actors: Array<{ id: string; name: string; count: number }>;
  actions: Array<{ value: string; count: number }>;
  colleges: Array<{ id: string; name: string }>;
};

/** Platform → Team & access (GET /platform/team). */
export type TeamMember = { id: string; name: string; email: string; title: string; status: string; lastSignIn: string | null; colleges: number; actions30: number; addedOn: string; you: boolean };

export type CollegeRow = {
  id: string;
  code: string;
  slug: string;
  name: string;
  city: string | null;
  institution: InstitutionKind | null;
  stage: string;
  stageLabel: string;
  stageColor: string;
  modules: string[];
  students: number;
  acv: number | null;
  renewsOn: string | null;
  renewSoon: boolean;
  lastActivity: string;
  createdAt: string;
  setupDone: number;
  daysInStage: number;
  accountOwner: string | null;
};

export type CollegeList = { items: CollegeRow[]; counts: { all: number; live: number; onboarding: number; renewing: number }; owners: string[]; years: string[]; page: number; pageSize: number; total: number; pageCount: number; withModule: number | null };

export type CollegeDetail = CollegeRow & {
  workspace: string;
  type: string;
  shortName: string;
  affiliation: string | null;
  state: string | null;
  emailDomain: string | null;
  setupDone: number;
  setupNote: string;
  acvFull: number | null;
  renewal: string;
  /** The College Admin and any backup admins: where each login stands and which action fits it. */
  admin: AdminLogin | null;
  backupAdmins: AdminLogin[];
  /** The invoice already issued for the period running now (a price change doesn't touch it). */
  currentInvoice: string | null;
  accountOwner: string | null;
  /** Each module on the subscription, with its features — `on: false` = switched off for this college. */
  moduleItems: Array<{ key: string; name: string; description: string; built: boolean; color: string; icon: string; price: string; trial: string | null; features: Array<Feature & { on: boolean }> }>;
  requests: Array<{ id: string; key: string; name: string; description: string; built: boolean; color: string; icon: string; price: string; features: Array<Feature & { on: boolean }>; by: string; calc: string; from: string; amount: number }>;
  /** Modules it can still get — with their features, all on until some are unticked. */
  addable: Array<{ key: string; name: string; description: string; built: boolean; color: string; icon: string; price: string; prorated: number | null; model: 'PER_STUDENT' | 'PER_PERSON' | 'PER_RESIDENT' | 'FLAT'; unitPrice: number; quantity: number; unitLabel: string; features: Array<Feature & { on: boolean }> }>;
  canAddModules: boolean;
  /** People holding a module's main role (Placement Officer, LMS Manager, Hall Manager, …) across its modules. */
  moduleAdmins: number;
  /** `left`: for a step not done, what is still missing ("1,752 / 2,500 · needs 2,250"). */
  setupSteps: Array<{ n: number; key: string; title: string; detail: string; done: boolean; progress: number | null; left: string | null }>;
  /** The 8 steps in the three phases the College Admin's own Setup page shows. */
  setupPhases: Array<{ key: string; title: string; steps: number[] }>;
  /** Each switched-on module's own setup: its checks (a note is what it holds, or what to do), then Opened. */
  setupModules: Array<{ key: string; name: string; color: string; icon: string; done: boolean; checks: Array<{ label: string; ok: boolean; note: string | null }> }>;
  /** The current term (containing today), a renewed next term, and the renewal — the latest term's last day. */
  subscription: {
    status: string;
    startsOn: string;
    renewsOn: string;
    poNumber: string | null;
    termMonths: number;
    next: { startsOn: string; renewsOn: string; poNumber: string | null; termMonths: number } | null;
    renewal: string;
    renewIn: number | null;
    previousAcv: number | null;
  } | null;
  pricing: {
    platformFee: number;
    discountPct: number;
    gstPct: number;
    discountLimit: number;
    lines: Array<{ key: string; name: string; model: 'PER_STUDENT' | 'PER_PERSON' | 'PER_RESIDENT' | 'FLAT'; unitPrice: number; quantity: number; unitLabel: string; listPrice: number | null }>;
  } | null;
};

/**
 * A College Admin's login. state: ACTIVE (signed in at least once), NEVER_SIGNED_IN (has a password, never used it),
 * INVITED / INVITE_EXPIRED (no password yet), NOT_INVITED, BOUNCED. An invite can be resent only without a password.
 */
export type AdminLogin = {
  id: string;
  name: string;
  email: string;
  designation: string | null;
  status: string;
  state: 'ACTIVE' | 'NEVER_SIGNED_IN' | 'INVITED' | 'INVITE_EXPIRED' | 'NOT_INVITED' | 'BOUNCED';
  lastSignIn: string | null;
  temporaryPassword: boolean;
  hasPassword: boolean;
  canResendInvite: boolean;
};
export const ADMIN_STATE_LABEL: Record<AdminLogin['state'], string> = {
  ACTIVE: 'Active',
  NEVER_SIGNED_IN: 'Never signed in',
  INVITED: 'Invited',
  INVITE_EXPIRED: 'Invite expired',
  NOT_INVITED: 'Not invited',
  BOUNCED: 'Invite bounced',
};

export type PricingModel = 'PER_STUDENT' | 'PER_PERSON' | 'PER_RESIDENT' | 'FLAT';

export type Draft = {
  id: string;
  stage: string;
  college: { name: string; shortName: string; code: string; slug: string; type: string; institution: InstitutionKind | null; affiliation: string; city: string; state: string; students: number; emailDomain: string };
  draft: {
    /** The plan picked in Step 2 (null = modules priced one by one). */
    planKey: string | null;
    admin: { name: string; title: string; email: string; backup: { name: string; email: string } | null; hasPassword: boolean };
    modules: Array<{ key: string; on: boolean; pricingModel: PricingModel; unitPrice: number; disabled: string[] }>;
    commercials: { cycle: 'ANNUAL' | 'SEMESTER' | 'MONTHLY'; trialDays: 0 | 14 | 30; startsOn: string; termMonths: 12 | 24 | 36; discountPct: number; poNumber: string; platformFee?: number };
    savedAt: string;
  };
  quote: { lines: Array<{ moduleKey: string; pricingModel: PricingModel; unitPrice: number; quantity: number; amount: number }>; platformFee: number; subtotal: number; discount: number; taxable: number; gst: number; total: number; invoices: number; perInvoice: number; cycle: string };
  /** The first invoice, worked out by the invoice code itself (null = nothing billable yet). */
  firstInvoice: { on: string; periodStart: string; periodEnd: string; subtotal: number; discount: number; taxable: number; cgst: number; sgst: number; igst: number; total: number } | null;
  /** Kalvi's state — decides CGST + SGST vs IGST. */
  sellerState: string | null;
  catalog: Array<{ key: string; name: string; description: string; color: string; icon: string; pricing: { model: PricingModel; unitPrice: number; unitLabel: string; label: string }; quantity: number; built: boolean; features: Feature[] }>;
  plans: Plan[];
  checks: Array<{ key: string; ok: boolean; label: string; blocking: boolean; recommendation?: boolean }>;
  platformFee: number;
  discountLimit: number;
};

/** A module's feature (resource) — what a plan or a college can switch off. */
export type Feature = { key: string; label: string; hint: string };
/** Platform → Plans & pricing. */
export type PlanModule = { key: string; pricingModel: PricingModel; unitPrice: number; disabled: string[] };
export type Plan = {
  id: string;
  key: string;
  name: string;
  description: string;
  /** released: false — "coming soon": listed on the plan, never switched on or billed. */
  modules: Array<PlanModule & { name: string; color: string; icon: string; features: number; featuresOn: number; released: boolean }>;
  platformFee: number;
  trialDays: 0 | 14 | 30;
  maxStudents: number | null;
  featured: boolean;
  active: boolean;
  sortOrder: number;
  perStudent: number;
  updatedAt: string;
  colleges?: number;
};
export type PlanCatalog = {
  items: Plan[];
  catalog: Array<{ key: string; name: string; description: string; color: string; icon: string; pricing: { model: PricingModel; unitPrice: number; unitLabel: string; label: string }; built: boolean; features: Feature[] }>;
  platformFee: number;
};

export const INSTITUTION_KINDS = ['AUTONOMOUS', 'AFFILIATED', 'UNIVERSITY'] as const;
export type InstitutionKind = (typeof INSTITUTION_KINDS)[number];
export const INSTITUTION_LABEL: Record<InstitutionKind, string> = { AUTONOMOUS: 'Autonomous', AFFILIATED: 'Affiliated', UNIVERSITY: 'University' };
export const UNIVERSITIES = [
  'Anna University',
  'University of Madras',
  'Bharathiar University',
  'Bharathidasan University',
  'Madurai Kamaraj University',
  'Manonmaniam Sundaranar University',
  'Periyar University',
  'Thiruvalluvar University',
  'Alagappa University',
  'Annamalai University',
  'Mother Teresa Women’s University',
  'The Tamil Nadu Dr. M.G.R. Medical University',
  'Tamil Nadu Agricultural University',
  'Tamil Nadu Veterinary and Animal Sciences University',
  'Pondicherry University',
  'Visvesvaraya Technological University',
  'APJ Abdul Kalam Technological University',
  'JNTU Hyderabad',
  'JNTU Kakinada',
  'JNTU Anantapur',
  'Osmania University',
  'Savitribai Phule Pune University',
  'University of Mumbai',
] as const;
export const INDIAN_STATES = ['Tamil Nadu', 'Puducherry', 'Kerala', 'Karnataka', 'Andhra Pradesh', 'Telangana', 'Maharashtra', 'Goa', 'Gujarat', 'Rajasthan', 'Madhya Pradesh', 'Chhattisgarh', 'Odisha', 'West Bengal', 'Bihar', 'Jharkhand', 'Uttar Pradesh', 'Uttarakhand', 'Himachal Pradesh', 'Punjab', 'Haryana', 'Delhi', 'Jammu and Kashmir', 'Assam', 'Meghalaya', 'Manipur', 'Mizoram', 'Nagaland', 'Tripura', 'Arunachal Pradesh', 'Sikkim'] as const;

export const COLLEGE_TYPES = ['Engineering', 'Arts & Science', 'Polytechnic', 'Pharmacy', 'Management', 'Commerce', 'University', 'Medical'] as const;

// The modules' own price words (server manifests, invoices): per student, per person, per resident, flat.
export const MODEL_LABEL: Record<PricingModel, string> = {
  PER_STUDENT: 'Per student / year',
  PER_PERSON: 'Per person / year',
  PER_RESIDENT: 'Per resident / year',
  FLAT: 'Flat / year',
};
export const MODEL_UNIT: Record<PricingModel, string> = { PER_STUDENT: 'student', PER_PERSON: 'person', PER_RESIDENT: 'resident', FLAT: 'flat' };

/** Client-side mirror of the server quote (live receipt while typing; server re-computes on save). */
export function estimateQuantity(model: PricingModel, students: number) {
  if (model === 'FLAT') return 1;
  if (model === 'PER_PERSON') return Math.round(students * 1.0693);
  if (model === 'PER_RESIDENT') return Math.round(students * 0.218);
  return students;
}

/** How a quantity is worked out from the licensed students — shown beside it, so "× 535 persons" isn't a mystery. */
export function quantityHow(model: PricingModel, students: number) {
  if (model === 'PER_PERSON') return `${fmtInt(students)} students + staff (≈7%)`;
  if (model === 'PER_RESIDENT') return `≈22% of ${fmtInt(students)} students live in hostels`;
  return null;
}
const fmtInt = (n: number) => n.toLocaleString('en-IN');

/** GST on a taxable value as an invoice splits it: CGST + SGST inside the seller's state, IGST across states. */
export function gstSplit(gst: number, sellerState: string | null, buyerState: string | null) {
  const intra = !!sellerState && !!buyerState && sellerState.trim().toLowerCase() === buyerState.trim().toLowerCase();
  const cgst = intra ? Math.round(gst / 2) : 0;
  return { intra, cgst, sgst: intra ? gst - cgst : 0, igst: intra ? 0 : gst };
}

/**
 * The annual quote, rounded the way the server's quote and an invoice round it (discount, then GST), so the number
 * here is the one the Pricing tab and the annual invoice show. `mods`: the modules sold (on and released).
 */
export function liveQuote(platformFee: number, students: number, mods: Array<{ pricingModel: PricingModel; unitPrice: number }>, c: { discountPct: number; cycle: 'ANNUAL' | 'SEMESTER' | 'MONTHLY' }, gstPct = 18) {
  const lines = mods.map((m) => {
    const quantity = estimateQuantity(m.pricingModel, students);
    return { ...m, quantity, amount: m.pricingModel === 'FLAT' ? m.unitPrice : m.unitPrice * quantity };
  });
  const subtotal = platformFee + lines.reduce((a, l) => a + l.amount, 0);
  const discount = Math.round(subtotal * (c.discountPct / 100));
  const taxable = subtotal - discount;
  const gst = Math.round(taxable * (gstPct / 100));
  const total = taxable + gst;
  const invoices = c.cycle === 'ANNUAL' ? 1 : c.cycle === 'SEMESTER' ? 2 : 12;
  const perInvoice = c.cycle === 'MONTHLY' ? (total * 1.05) / 12 : total / invoices;
  return { lines, subtotal, discount, taxable, gst, total, invoices, perInvoice };
}

/** A plan's yearly price for a number of students: its platform fee and released modules, the discount, then GST. */
export function planEstimate(p: Plan, students: number, discountPct = 0) {
  return liveQuote(p.platformFee, students, p.modules.filter((m) => m.released), { discountPct, cycle: 'ANNUAL' }).total;
}

/** One college at a glance — the Overview tab of /platform/colleges/:id, across every module. */
export type CollegeOverview = {
  tiles: { students: number; staff: number; active7: number; licensed: number; renewsIn: number | null; acv: number | null };
  alerts: Array<{ tone: 'danger' | 'warn'; text: string }>;
  lastUsed: string | null;
  admin: { name: string; email: string; status: string; lastSignIn: string | null } | null;
  /** The last 30 days, oldest first: this college's people who signed in per day. */
  daily: Array<{ date: string; signIns: number }>;
  /** Every module — the ones the college has first: active, on trial, trial ended, or not taken ('off'); with its numbers for this college when the module reports them. */
  modules: Array<{ key: string; name: string; shortName: string; icon: string; status: 'active' | 'trial' | 'trialEnded' | 'off'; trialEndsOn: string | null; insights: ModuleInsights | null; failed: boolean }>;
  recent: Array<{ id: string; at: string; who: string; action: string; summary: string; kalvi: boolean }>;
};

/** Everything logged at one college — the Activity tab. */
export type CollegeActivity = {
  items: Array<{ id: string; at: string; who: string; role: string | null; action: string; summary: string; entityType: string; module: string; source: string; ip: string | null; before: unknown; after: unknown }>;
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  modules: Array<{ key: string; label: string }>;
  actions: Array<{ value: string; count: number }>;
  actors: Array<{ id: string; name: string; count: number }>;
};
