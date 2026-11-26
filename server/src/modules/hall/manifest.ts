import type { ModuleManifest } from '../../core/modules/types.js';
import { prisma } from '../../db/prisma.js';
import { addDays, atLocal, DEFAULT_SLOTS, expandTeam, HALL_SETTINGS, isoOf, jobsFor, localNow, span, timezoneOf, toDate } from './common.js';
import { hallInsights } from './insights.js';
import { runScan } from './notices.js';
import { hallRouter } from './routes.js';
import { SUPPORT_ROLE } from './support-role.js';

/**
 * Hall booking — halls and labs booked by the college's slots, movie-ticket style: pick a day, a hall and its free
 * slots; it's confirmed straight away or waits for approval by the hall's rule; the hall's team (in-charge, cleaning,
 * electrical / AV, AC, security) is told, gets a task per booking to mark ready, and is reminded the day before.
 * Support staff (role "Hall support staff") see only My duties.
 */
export const manifest: ModuleManifest = {
  key: 'hall',
  name: 'Hall booking',
  shortName: 'Halls',
  description: 'Halls and labs with approvals',
  color: '#7A5BB0',
  icon: 'M5 21V3h14v18M2 21h20',
  built: true,
  pricing: { model: 'FLAT', unitPrice: 18000, unitLabel: 'flat', label: 'Flat / year' },
  sortOrder: 50,
  resources: [
    // One row per page of the sidebar; its actions are that page's buttons. View = the page shows in the sidebar.
    { key: 'book', label: 'Book a hall', hint: 'View = see the halls and their free sessions · Create = Book now, and ask someone to move', actions: ['view', 'create'] },
    { key: 'calendar', label: 'Calendar', hint: 'The month of bookings and academic-calendar days', actions: ['view'] },
    { key: 'schedule', label: 'Schedule', hint: 'Every hall’s day — and the names of everyone’s bookings', actions: ['view'] },
    { key: 'mybookings', label: 'My bookings', hint: 'Their own bookings · Edit = change the time · Delete = cancel', actions: ['view', 'edit', 'delete'] },
    { key: 'approvals', label: 'Approvals', hint: 'Requests to decide · Approve = approve or not approve any hall’s requests (Hall Manager). A hall’s in-charge and its approval steps get Approvals for their own requests.', actions: ['view', 'approve'] },
    { key: 'reports', label: 'Reports', hint: 'Hall booking reports · Export = preview, print and download', actions: ['view', 'export'] },
    // Also given automatically to anyone on a hall's team (see hooks.extraPermissions).
    { key: 'duties', label: 'My duties', hint: 'The get-ready tasks for a hall’s bookings · Edit = mark them ready / done. Anyone on a hall’s team already gets this.', actions: ['view', 'edit'] },
    {
      key: 'people',
      label: 'People',
      hint: 'Everyone active in Hall booking · Create = add staff with a Hall booking role · Approve = make active / inactive · Delete = take off Hall booking (the account stays) · Edit and Delete reach only them',
      actions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
    },
    { key: 'manage', label: 'Halls & settings', hint: 'Halls, their rules, team, time slots, closed days and notices · Create = add a hall · Edit = change them · Delete = remove a hall', actions: ['view', 'create', 'edit', 'delete'] },
    // Book, and approve requests for, halls blocked by the academic calendar (holidays/vacations set to block).
    { key: 'blocked', label: 'Special requests (blocked days)', hint: 'Book a blocked hall straight away, and approve others’ requests to book one (academic calendar blocks).', actions: ['approve'] },
  ],
  // The earlier, broader permissions (Halls & labs, Bookings …) → the page ones that do the same, so nobody gains or
  // loses anything when this changed (2026-10-21).
  renamedPermissions: {
    'hall.spaces.view': ['hall.book.view', 'hall.calendar.view'],
    'hall.spaces.create': ['hall.manage.view', 'hall.manage.create', 'hall.people.view'],
    'hall.spaces.edit': ['hall.manage.view', 'hall.manage.edit', 'hall.people.view'],
    'hall.spaces.delete': ['hall.manage.view', 'hall.manage.delete'],
    'hall.bookings.view': ['hall.schedule.view', 'hall.reports.view', 'hall.reports.export'],
    'hall.bookings.create': ['hall.book.view', 'hall.book.create', 'hall.calendar.view', 'hall.mybookings.view', 'hall.mybookings.edit', 'hall.mybookings.delete'],
    'hall.bookings.edit': ['hall.mybookings.view', 'hall.mybookings.edit'],
    'hall.bookings.delete': ['hall.mybookings.view', 'hall.mybookings.delete'],
    'hall.bookings.approve': ['hall.approvals.view', 'hall.approvals.approve'],
    'hall.bookings.export': ['hall.reports.view', 'hall.reports.export'],
    'hall.duties.view': ['hall.duties.view', 'hall.duties.edit'],
    'hall.blocked.create': ['hall.blocked.approve'],
  },
  widgets: [
    { id: 'hall.tasks', title: 'Hall requests', permission: 'hall.approvals.view', kind: 'task', order: 50 },
    { id: 'hall.asks', title: 'Asks to move your hall booking', permission: 'hall.mybookings.view', kind: 'task', order: 49 },
    { id: 'hall.duties', title: 'Hall tasks', permission: 'hall.duties.view', kind: 'task', order: 48 },
    { id: 'hall.agenda', title: 'Hall bookings', permission: 'hall.mybookings.view', kind: 'agenda', order: 50 },
  ],
  participationStates: [],
  terminologyKeys: [],
  settingsSchema: HALL_SETTINGS,
  defaultSettings: HALL_SETTINGS.parse({}),
  notificationEvents: [
    { key: 'hall.booked', label: 'Hall booked or approved', audience: 'The person who booked', channels: ['in_app', 'email'] },
    { key: 'hall.team', label: 'New booking in your hall', audience: 'Hall in-charge, cleaning, electrical / AV, security', channels: ['in_app', 'email'] },
    { key: 'hall.request', label: 'Hall request to approve', audience: 'Whoever approves at its step — in-charge, HOD, people chosen, or Hall Manager', channels: ['in_app', 'email'] },
    { key: 'hall.decided', label: 'Hall request not approved or expired', audience: 'The person who booked', channels: ['in_app', 'email'] },
    { key: 'hall.step', label: 'Hall request approved at a step — moving on', audience: 'The person who booked', channels: ['in_app'] },
    { key: 'hall.cancelled', label: 'Hall booking cancelled', audience: 'The hall’s team and the person who booked', channels: ['in_app', 'email'] },
    { key: 'hall.reminder', label: 'Hall booking tomorrow', audience: 'The hall’s team and the person who booked', channels: ['in_app', 'email'] },
    { key: 'hall.ask', label: 'Asked to move your hall booking', audience: 'The person who booked', channels: ['in_app', 'email'] },
    { key: 'hall.ask_sent', label: 'Your ask to move was sent', audience: 'The person who asked', channels: ['in_app', 'email'] },
    { key: 'hall.ask_reply', label: 'Answer to your ask to move', audience: 'The person who asked', channels: ['in_app', 'email'] },
    { key: 'hall.moved', label: 'Hall booking moved to another time', audience: 'The hall’s team', channels: ['in_app', 'email'] },
    { key: 'hall.note', label: 'Note about a booking from the person who booked', audience: 'The people getting the hall ready', channels: ['in_app'] },
    { key: 'hall.ready', label: 'Hall ready for the event', audience: 'The person who booked and the hall in-charge', channels: ['in_app', 'email'] },
    { key: 'hall.not_ready', label: 'Hall not ready an hour before', audience: 'The hall in-charge and the jobs not ready', channels: ['in_app', 'email'] },
  ],
  nav: [
    // Charts, the events calendar and what's coming up — for whoever sees Reports (it opens Hall booking for them).
    { label: 'Dashboard', href: '/hall/dashboard', permission: 'hall.reports.view' },
    // Charts of the halls and the people who book them — one, several or all.
    { label: 'Analytics', href: '/hall/analytics', permission: 'hall.reports.view' },
    { label: 'Book a hall', href: '/hall', permission: 'hall.book.view', audience: 'all' },
    // Month view: holidays, events and every hall's bookings — click a date to book for it.
    { label: 'Calendar', href: '/hall/calendar', permission: 'hall.calendar.view', audience: 'all' },
    { label: 'Schedule', href: '/hall/schedule', permission: 'hall.schedule.view' },
    { label: 'My bookings', href: '/hall/bookings', permission: 'hall.mybookings.view', audience: 'all' },
    { label: 'Approvals', href: '/hall/approvals', permission: 'hall.approvals.view' },
    { label: 'Reports', href: '/hall/reports', permission: 'hall.reports.view' },
    { label: 'My duties', href: '/hall/duties', permission: 'hall.duties.view' },
    { label: 'People', href: '/hall/people', permission: 'hall.people.view' },
    { label: 'Halls & settings', href: '/hall/manage', permission: 'hall.manage.view' },
  ],
  roleTemplates: [
    {
      key: 'hall_manager',
      name: 'Hall Manager',
      group: 'Hall booking',
      description: 'Sets up halls and their rules, and approves hall and lab bookings for the whole college.',
      scope: 'COLLEGE',
      system: true,
      grants: {
        book: ['view', 'create'],
        calendar: ['view'],
        schedule: ['view'],
        mybookings: ['view', 'edit', 'delete'],
        approvals: ['view', 'approve'],
        reports: ['view', 'export'],
        people: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
        manage: ['view', 'create', 'edit', 'delete'],
      },
    },
    // Cleaners, electricians, AC and security staff: nothing — being on a hall's team gives them My duties.
    { key: SUPPORT_ROLE.key, name: SUPPORT_ROLE.name, group: 'Hall booking', description: SUPPORT_ROLE.description, scope: 'OWN', system: true, personKind: 'STAFF', grants: {} },
    {
      key: 'principal',
      grants: { book: ['view', 'create'], calendar: ['view'], schedule: ['view'], mybookings: ['view', 'edit', 'delete'], approvals: ['view', 'approve'], reports: ['view', 'export'] },
    },
    { key: 'hod', grants: { book: ['view', 'create'], calendar: ['view'], schedule: ['view'], mybookings: ['view', 'edit', 'delete'], reports: ['view', 'export'] } },
    { key: 'faculty', grants: { book: ['view', 'create'], calendar: ['view'], mybookings: ['view', 'edit', 'delete'] } },
  ],
  hooks: {
    // A college day in slots, ready to change in Halls & settings.
    onModuleEnabled: async ({ collegeId }) => {
      if (await prisma.hallSlot.count({ where: { collegeId } })) return;
      await prisma.hallSlot.createMany({ data: DEFAULT_SLOTS.map(([startsAt, endsAt], i) => ({ collegeId, startsAt, endsAt, sortOrder: i })) });
    },
    // On a hall's team → Duties; its in-charge, anyone who approves bookings, or anyone a hall's approval steps name
    // (chosen people; a head of department when a hall has an HOD step; whoever a request waits on) → Approvals.
    extraPermissions: async (collegeId, userId, perms) => {
      const teams = await prisma.hallTeamMember.findMany({ where: { collegeId, userId }, select: { role: true } });
      const keys: string[] = [];
      if (teams.length) keys.push('hall.duties.view', 'hall.duties.edit');
      const approves =
        perms.has('hall.approvals.approve') ||
        teams.some((t) => t.role === 'INCHARGE') ||
        (await prisma.hallApprovalStep.count({ where: { collegeId, userIds: { has: userId } } })) > 0 ||
        ((await prisma.department.count({ where: { collegeId, hodId: userId } })) > 0 && (await prisma.hallApprovalStep.count({ where: { collegeId, kind: 'HOD' } })) > 0) ||
        (await prisma.hallBooking.count({ where: { collegeId, status: 'PENDING', approverIds: { has: userId } } })) > 0;
      if (approves) keys.push('hall.approvals.view');
      return keys;
    },
    setupState: async (collegeId) => {
      const [halls, bookings] = await Promise.all([prisma.hall.count({ where: { collegeId } }), prisma.hallBooking.count({ where: { collegeId } })]);
      return {
        configured: halls > 0,
        opened: bookings > 0,
        configureHref: '/hall/manage',
        openLabel: 'Book a hall',
        configureDetail: halls ? `${halls} hall${halls === 1 ? '' : 's'} ready` : undefined,
        openDetail: bookings ? `${bookings} booking${bookings === 1 ? '' : 's'}` : undefined,
      };
    },
  },
  jobs: { 'hall.scan': async () => void (await runScan()) },
  schedules: [{ cron: '*/15 * * * *', type: 'hall.scan' }],
  widgetProviders: {
    'hall.tasks': async (ctx) => {
      // College-wide approvers see every request; an in-charge, those of their halls; anyone, those waiting on their step.
      const everywhere = ctx.perms.get('hall.approvals.approve') === 'COLLEGE';
      const mine = everywhere
        ? []
        : (await prisma.hallTeamMember.findMany({ where: { collegeId: ctx.collegeId, userId: ctx.userId, role: 'INCHARGE' }, select: { hallId: true } })).map((t) => t.hallId);
      // With approval steps, the request is theirs when it waits on their step.
      const pending = await prisma.hallBooking.count({
        where: {
          collegeId: ctx.collegeId,
          status: 'PENDING',
          ...(everywhere ? {} : { OR: [{ approvalStep: null, hallId: { in: mine } }, { approverIds: { has: ctx.userId } }] }),
        },
      });
      return pending ? { tasks: [{ title: `${pending} hall request${pending === 1 ? '' : 's'} to decide`, meta: 'Hall booking', action: 'Review', href: '/hall/approvals', priority: 2 }] } : {};
    },
    'hall.duties': async (ctx) => {
      // A hall team member's tasks still to get ready, today and tomorrow.
      const today = localNow(await timezoneOf(ctx.collegeId)).date;
      const teams = await prisma.hallTeamMember.findMany({ where: { collegeId: ctx.collegeId, userId: ctx.userId }, select: { hallId: true, role: true } });
      if (!teams.length) return {};
      const rows = await prisma.hallBooking.findMany({
        where: { collegeId: ctx.collegeId, status: 'CONFIRMED', hallId: { in: [...new Set(teams.map((t) => t.hallId))] }, date: { gte: toDate(today), lte: toDate(addDays(today, 1)) } },
        select: { needs: true, startsAt: true, date: true, hall: { select: { team: { select: { role: true, user: { select: { id: true } } } } } }, duties: { select: { role: true, readyAt: true } } },
      });
      let open = 0;
      for (const b of rows) {
        const mine = new Set(
          expandTeam(b.hall.team)
            .filter((m) => m.user.id === ctx.userId)
            .map((m) => m.role),
        );
        const jobs = jobsFor(b.hall.team, { needs: b.needs, startsAt: b.startsAt, date: isoOf(b.date) }).filter((r) => mine.has(r) || mine.has('INCHARGE'));
        open += jobs.filter((r) => !b.duties.some((d) => d.role === r && d.readyAt)).length;
      }
      return open ? { tasks: [{ title: `${open} hall task${open === 1 ? '' : 's'} to get ready`, meta: 'Today and tomorrow', action: 'Open', href: '/hall/duties', priority: 1 }] } : {};
    },
    'hall.asks': async (ctx) => {
      // Someone needs the slots of your booking — answer before it starts.
      const asks = await prisma.hallBooking.findMany({
        where: { collegeId: ctx.collegeId, status: 'ASKING', askedBooking: { bookedById: ctx.userId } },
        select: { askedBookingId: true, bookedBy: { select: { name: true } } },
        orderBy: { date: 'asc' },
      });
      if (!asks.length) return {};
      const one = asks.length === 1 ? asks[0]! : null;
      return {
        tasks: [
          {
            title: one ? `${one.bookedBy.name} asks you to move a hall booking` : `${asks.length} asks to move your hall bookings`,
            meta: 'Hall booking',
            action: 'Answer',
            href: one ? `/hall/bookings?open=${one.askedBookingId}` : '/hall/bookings',
            priority: 1,
          },
        ],
      };
    },
    'hall.agenda': async (ctx) => {
      const tz = await timezoneOf(ctx.collegeId);
      const today = localNow(tz).date;
      const rows = await prisma.hallBooking.findMany({
        where: { collegeId: ctx.collegeId, bookedById: ctx.userId, status: 'CONFIRMED', date: { gte: toDate(today) } },
        include: { hall: { select: { name: true } } },
        orderBy: [{ date: 'asc' }, { startsAt: 'asc' }],
        take: 5,
      });
      return { agenda: rows.map((b) => ({ at: atLocal(b.date.toISOString().slice(0, 10), b.startsAt, tz), title: b.hall.name, meta: `${b.title} · ${span(b.startsAt, b.endsAt)}` })) };
    },
  },
  platformInsights: hallInsights,
  router: hallRouter,
};
