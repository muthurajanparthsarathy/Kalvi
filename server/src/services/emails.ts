import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { sendMail, type MailResult } from './mailer.js';

/** Minimal, inline-styled email layout matching the Inset look. */
type Brand = { name: string; initials: string; color: string; unit?: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function initials(name: string): string {
  const words = name.replace(/[^A-Za-z ]/g, ' ').split(/\s+/).filter((w) => w && !/^(of|and|the|&)$/i.test(w));
  return ((words[0]?.[0] ?? 'K') + (words[1]?.[0] ?? '')).toUpperCase();
}

function button(label: string, url: string, primary = false): string {
  const bg = primary ? '#17181B' : '#ffffff';
  const fg = primary ? '#ffffff' : '#17181B';
  return `<a href="${esc(url)}" style="display:block;text-align:center;padding:13px 20px;border-radius:10px;border:1.5px solid #17181B;background:${bg};color:${fg};font-size:15px;font-weight:600;text-decoration:none;margin:6px 0">${esc(label)}</a>`;
}

function layout(brand: Brand, bodyHtml: string, footer: string): string {
  return `<!doctype html><html><body style="margin:0;background:#F7F6F4;font-family:'Instrument Sans',-apple-system,'Segoe UI',Roboto,sans-serif;color:#17181B">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border:1px solid #EAE9E5;border-radius:12px">
<tr><td style="padding:22px 32px;border-bottom:1px solid #EFEEEA">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:36px;height:36px;border-radius:9px;background:${brand.color};color:#fff;font-weight:600;font-size:12px;text-align:center">${esc(brand.initials)}</td>
<td style="padding-left:12px;line-height:1.3"><b style="font-weight:600">${esc(brand.name)}</b>${brand.unit ? `<br><span style="color:#6B6F76;font-size:12.5px">${esc(brand.unit)}</span>` : ''}</td>
</tr></table></td></tr>
<tr><td style="padding:28px 32px;font-size:15px;line-height:1.6">${bodyHtml}</td></tr>
<tr><td style="padding:16px 32px 22px;border-top:1px solid #EFEEEA;font-size:12px;color:#6B6F76;line-height:1.55">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

const KALVI: Brand = { name: 'Kalvi', initials: 'K', color: '#17181B' };

async function brandFor(collegeId: string | null | undefined, unit?: string): Promise<Brand> {
  if (!collegeId) return KALVI;
  const c = await prisma.college.findUnique({ where: { id: collegeId }, select: { name: true, brandColor: true } });
  if (!c) return KALVI;
  return { name: c.name, initials: initials(c.name), color: c.brandColor, unit };
}

const fmtDate = (d: Date, tz = env.APP_TIMEZONE_DEFAULT) =>
  new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', timeZone: tz }).format(d);

// ───────────────────────────── Templates ─────────────────────────────

export async function sendPasswordResetEmail(p: { userId: string; email: string; name: string; url: string }): Promise<MailResult> {
  const user = await prisma.user.findUnique({ where: { id: p.userId }, select: { collegeId: true } });
  const brand = await brandFor(user?.collegeId);
  const first = p.name.split(' ')[0] ?? p.name;
  const html = layout(
    brand,
    `<p>Hi ${esc(first)},</p><p>We received a request to reset your Kalvi password. The link works for one hour and can be used once.</p>${button('Choose a new password', p.url, true)}<p style="font-size:13.5px;color:#45484F">If you didn’t ask for this, ignore this email — your password stays the same.</p>`,
    `Sent by ${esc(brand.name)} via Kalvi.`,
  );
  return sendMail({
    to: p.email,
    subject: 'Reset your Kalvi password',
    html,
    text: `Hi ${first},\n\nReset your password (valid 1 hour, single use):\n${p.url}\n\nIf you didn't ask for this, ignore this email.`,
    template: 'password_reset',
    collegeId: user?.collegeId,
    userId: p.userId,
    links: [{ label: 'Reset password', url: p.url }],
  });
}

/** Testing mode (DEFAULT_PASSWORD): the account is already active — sign in with the default password. */
export async function sendDefaultPasswordEmail(p: { collegeId: string; userId: string; email: string; name: string; roleLabel: string; password: string; signInUrl: string; invitedBy?: string | null }): Promise<MailResult> {
  const brand = await brandFor(p.collegeId);
  const first = p.name.split(' ')[0] ?? p.name;
  const row = (k: string, v: string) => `<tr><td style="padding:6px 12px 6px 0;color:#6B6F76">${esc(k)}</td><td style="padding:6px 0;font-family:ui-monospace,Menlo,Consolas,monospace;font-weight:600">${esc(v)}</td></tr>`;
  const html = layout(
    brand,
    `<p>Hi ${esc(first)},</p><p>${p.invitedBy ? `${esc(p.invitedBy)} has` : 'You have been'} added you to ${esc(brand.name)} on Kalvi as <b style="font-weight:600">${esc(p.roleLabel)}</b>. Your account is ready — sign in with:</p><table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 14px;font-size:14px">${row('Email', p.email)}${row('Password', p.password)}</table>${button('Sign in', p.signInUrl, true)}<p style="font-size:13.5px;color:#45484F">You can change your password any time with “Forgot password” on the sign-in page.</p>`,
    `Sent by ${esc(brand.name)} via Kalvi.`,
  );
  return sendMail({
    to: p.email,
    subject: `Your ${brand.name} account is ready`,
    html,
    text: `Hi ${first},

You have been added to ${brand.name} on Kalvi as ${p.roleLabel}. Sign in at ${p.signInUrl}
Email: ${p.email}
Password: ${p.password}

Change it any time with "Forgot password".`,
    template: 'account_default_password',
    collegeId: p.collegeId,
    userId: p.userId,
    relatedType: 'user',
    relatedId: p.userId,
    links: [{ label: 'Sign in', url: p.signInUrl }],
  });
}

export async function sendAccountInviteEmail(p: {
  collegeId: string;
  userId: string;
  email: string;
  name: string;
  roleLabel: string;
  url: string;
  expiresAt: Date;
  invitedBy?: string | null;
}): Promise<MailResult> {
  const brand = await brandFor(p.collegeId);
  const first = p.name.split(' ')[0] ?? p.name;
  const html = layout(
    brand,
    `<p>Hi ${esc(first)},</p><p>${p.invitedBy ? `${esc(p.invitedBy)} has` : 'You have been'} invited you to ${esc(brand.name)} on Kalvi as <b style="font-weight:600">${esc(p.roleLabel)}</b>.</p><p>Set a password to activate your account.</p>${button('Accept invite & set password', p.url, true)}<p style="font-size:13.5px;color:#45484F">The link works until <b style="font-weight:600;color:#17181B">${esc(fmtDate(p.expiresAt))}</b> and can be used once.</p>`,
    `This link is personal to you. Sent by ${esc(brand.name)} via Kalvi.`,
  );
  return sendMail({
    to: p.email,
    subject: `Your ${brand.name} account is ready`,
    html,
    text: `Hi ${first},\n\nYou have been invited to ${brand.name} on Kalvi as ${p.roleLabel}.\nSet your password: ${p.url}\n\nThe link expires on ${fmtDate(p.expiresAt)} and works once.`,
    template: 'account_invite',
    collegeId: p.collegeId,
    userId: p.userId,
    relatedType: 'user',
    relatedId: p.userId,
    links: [{ label: 'Accept invite', url: p.url }],
  });
}

export async function sendCollegeAdminInviteEmail(p: {
  collegeId: string;
  userId: string;
  email: string;
  name: string;
  collegeName: string;
  url: string;
  expiresAt: Date;
  trialDays: number;
}): Promise<MailResult> {
  const first = p.name.split(' ')[0] ?? p.name;
  const html = layout(
    KALVI,
    `<p>Hi ${esc(first)},</p><p><b style="font-weight:600">${esc(p.collegeName)}</b> is ready on Kalvi and you are its College Admin. Set your password to start the three-phase setup — structure, people and modules.</p>${button('Set password & open workspace', p.url, true)}<p style="font-size:13.5px;color:#45484F">Your ${p.trialDays}-day trial has started. The link works until <b style="font-weight:600;color:#17181B">${esc(fmtDate(p.expiresAt))}</b>.</p>`,
    'Sent by the Kalvi platform team.',
  );
  return sendMail({
    to: p.email,
    subject: `${p.collegeName} is ready on Kalvi`,
    html,
    text: `Hi ${first},\n\n${p.collegeName} is ready on Kalvi and you are its College Admin.\nSet your password: ${p.url}\n\nThe link expires on ${fmtDate(p.expiresAt)}.`,
    template: 'college_admin_invite',
    collegeId: p.collegeId,
    userId: p.userId,
    relatedType: 'college',
    relatedId: p.collegeId,
    links: [{ label: 'Set password', url: p.url }],
  });
}

export async function sendParticipationEmail(p: {
  collegeId: string;
  userId: string;
  email: string;
  name: string;
  seasonName: string;
  batchLabel: string;
  startsOn: Date | null;
  closesAt: Date;
  willingUrl: string;
  notWillingUrl: string;
  invitationId: string;
  reminder?: number;
  studentLabel: string;
}): Promise<MailResult> {
  const brand = await brandFor(p.collegeId, 'Placement Cell');
  const first = p.name.split(' ')[0] ?? p.name;
  const by = fmtDate(p.closesAt);
  const begins = p.startsOn ? ` begin on ${fmtDate(p.startsOn)}` : ' are starting soon';
  const lead = p.reminder
    ? `<p>A quick reminder — we haven’t heard from you yet. Campus placements for batch <b style="font-weight:600">${esc(p.batchLabel)}</b>${begins}.</p>`
    : `<p>Campus placements for batch <b style="font-weight:600">${esc(p.batchLabel)}</b>${begins}. Please tell us whether you’d like to take part.</p>`;
  const html = layout(
    brand,
    `<p>Hi ${esc(first)},</p>${lead}${button('Willing to participate', p.willingUrl)}${button('Not willing to participate', p.notWillingUrl)}<p style="font-size:14px;color:#45484F">Please respond by <b style="font-weight:600;color:#17181B">${esc(by)}</b>. One click records your choice — no password needed.</p><div style="padding:14px 16px;border-radius:10px;background:#F2F1EE;font-size:13.5px;color:#3B3E44;line-height:1.55">Your choice only affects Placement. Your courses, events, hostel and everything else in ${esc(brand.name.split(' ')[0] ?? brand.name)} stay exactly the same. You can change this later from your profile.</div>`,
    `This link is personal to you and works until ${esc(by)}, 23:59. Sent by ${esc(brand.name)} via Kalvi.`,
  );
  return sendMail({
    to: p.email,
    subject: p.reminder
      ? `Reminder: campus placements ${p.seasonName} — will you take part?`
      : `Campus placements ${p.seasonName} — will you take part?`,
    html,
    text: `Hi ${first},\n\nCampus placements for batch ${p.batchLabel}${begins}. Will you take part?\n\nWilling to participate: ${p.willingUrl}\nNot willing to participate: ${p.notWillingUrl}\n\nPlease respond by ${by}. Your choice only affects Placement.`,
    template: p.reminder ? 'placement_reminder' : 'placement_invitation',
    collegeId: p.collegeId,
    userId: p.userId,
    relatedType: 'participation_invitation',
    relatedId: p.invitationId,
    links: [
      { label: 'Willing to participate', url: p.willingUrl },
      { label: 'Not willing to participate', url: p.notWillingUrl },
    ],
  });
}

export async function sendParticipationConfirmation(p: {
  collegeId: string;
  userId: string;
  email: string;
  name: string;
  headline: string;
  detail: string;
  ctaLabel?: string;
  ctaUrl?: string;
}): Promise<MailResult> {
  const brand = await brandFor(p.collegeId, 'Placement Cell');
  const first = p.name.split(' ')[0] ?? p.name;
  const html = layout(
    brand,
    `<p>Hi ${esc(first)},</p><p><b style="font-weight:600">${esc(p.headline)}</b></p><p>${esc(p.detail)}</p>${p.ctaUrl && p.ctaLabel ? button(p.ctaLabel, p.ctaUrl, true) : ''}`,
    `Sent by ${esc(brand.name)} via Kalvi.`,
  );
  return sendMail({
    to: p.email,
    subject: p.headline,
    html,
    text: `Hi ${first},\n\n${p.headline}\n${p.detail}${p.ctaUrl ? `\n\n${p.ctaLabel}: ${p.ctaUrl}` : ''}`,
    template: 'placement_confirmation',
    collegeId: p.collegeId,
    userId: p.userId,
    links: p.ctaUrl && p.ctaLabel ? [{ label: p.ctaLabel, url: p.ctaUrl }] : [],
  });
}

/** Plain notice email (renewal reminders, notices). */
export async function sendSimpleEmail(p: {
  collegeId?: string | null;
  userId?: string | null;
  to: string;
  name: string;
  subject: string;
  lines: string[];
  template: string;
  cta?: { label: string; url: string };
}): Promise<MailResult> {
  const brand = await brandFor(p.collegeId);
  const first = p.name.split(' ')[0] ?? p.name;
  const html = layout(
    brand,
    `<p>Hi ${esc(first)},</p>${p.lines.map((l) => `<p>${esc(l)}</p>`).join('')}${p.cta ? button(p.cta.label, p.cta.url, true) : ''}`,
    `Sent by ${esc(brand.name)} via Kalvi.`,
  );
  return sendMail({
    to: p.to,
    subject: p.subject,
    html,
    text: `Hi ${first},\n\n${p.lines.join('\n\n')}${p.cta ? `\n\n${p.cta.label}: ${p.cta.url}` : ''}`,
    template: p.template,
    collegeId: p.collegeId,
    userId: p.userId,
    links: p.cta ? [p.cta] : [],
  });
}

/** Placement Hub drive emails — invitation, approval decision, round schedule, result. Key facts in a table. */
export async function sendDriveEmail(p: {
  collegeId: string;
  userId: string;
  to: string;
  name: string;
  subject: string;
  intro: string;
  facts: Array<[string, string]>;
  lines?: string[];
  cta?: { label: string; url: string };
  /** Several buttons side by side (e.g. Accept / Decline). */
  actions?: Array<{ label: string; url: string; primary?: boolean }>;
  template: string;
  driveId: string;
}): Promise<MailResult> {
  const brand = await brandFor(p.collegeId, 'Training & Placement Cell');
  const first = p.name.split(' ')[0] ?? p.name;
  const facts = p.facts.filter(([, v]) => v);
  const table = facts.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:8px 0 14px;font-size:14px">${facts
        .map(([k, v]) => `<tr><td style="padding:6px 10px 6px 0;color:#6B6F76;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:6px 0;vertical-align:top">${esc(v).replace(/\n/g, '<br>')}</td></tr>`)
        .join('')}</table>`
    : '';
  const html = layout(
    brand,
    `<p>Hi ${esc(first)},</p><p>${esc(p.intro)}</p>${table}${
      p.actions?.length
        ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;margin:6px 0"><tr>${p.actions.map((a) => `<td style="padding:0 4px">${button(a.label, a.url, !!a.primary)}</td>`).join('')}</tr></table>`
        : ''
    }${p.cta ? button(p.cta.label, p.cta.url, true) : ''}${(p.lines ?? []).map((l) => `<p style="font-size:13.5px;color:#45484F">${esc(l)}</p>`).join('')}`,
    `Sent by ${esc(brand.name)} via Kalvi.`,
  );
  return sendMail({
    to: p.to,
    subject: p.subject,
    html,
    text: `Hi ${first},\n\n${p.intro}\n\n${facts.map(([k, v]) => `${k}: ${v}`).join('\n')}${p.actions?.length ? `\n\n${p.actions.map((a) => `${a.label}: ${a.url}`).join('\n')}` : ''}${p.lines?.length ? `\n\n${p.lines.join('\n')}` : ''}${p.cta ? `\n\n${p.cta.label}: ${p.cta.url}` : ''}`,
    template: p.template,
    collegeId: p.collegeId,
    userId: p.userId,
    relatedType: 'placement_drive',
    relatedId: p.driveId,
    links: [...(p.actions ?? []).map((a) => ({ label: a.label, url: a.url })), ...(p.cta ? [p.cta] : [])],
  });
}
