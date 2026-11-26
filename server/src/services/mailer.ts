import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env.js';
import { prisma } from '../db/prisma.js';
import { clock } from '../lib/clock.js';
import { logger } from '../lib/logger.js';
import type { EmailStatus } from '@prisma/client';

export type MailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  template: string;
  collegeId?: string | null;
  userId?: string | null;
  relatedType?: string;
  relatedId?: string;
  /** Action links — printed to the console in dev mode. */
  links?: Array<{ label: string; url: string }>;
};

export type MailResult = { id: string; status: EmailStatus };

let transporter: Transporter | null = null;
function transport(): Transporter {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
  }
  return transporter;
}

/**
 * Dev-only bounce simulation so "Bounced" states can be exercised without a
 * real mail provider: addresses on the reserved `.invalid` TLD bounce.
 */
function simulatedBounce(to: string): boolean {
  return !env.isProd && /\.invalid$/i.test(to.trim());
}

/**
 * Outside production, real delivery only goes to MAIL_DEV_ALLOWLIST entries
 * (exact addresses or `@domain`). Seed data is full of fake people and the
 * reminder jobs would otherwise mail them. MAIL_SEND_ALL=1 lifts the gate.
 */
function deliverable(to: string): boolean {
  if (env.isProd || env.MAIL_SEND_ALL) return true;
  const addr = to.trim().toLowerCase();
  return env.mailAllowlist.some((e) => (e.startsWith('@') ? addr.endsWith(e) : addr === e));
}

function printToConsole(input: MailInput, reason: string) {
  const lines = [
    '',
    `┌─ EMAIL (not delivered — ${reason}) ─────────────────────────`,
    `│ To:      ${input.to}`,
    `│ Subject: ${input.subject}`,
    `│ Template: ${input.template}`,
    ...(input.links ?? []).map((l) => `│ ▸ ${l.label}: ${l.url}`),
    '│',
    ...input.text.split('\n').map((l) => `│ ${l}`),
    '└──────────────────────────────────────────────────────────────────',
    '',
  ];
  // Deliberately console, not pino: the developer copies links from here.
  console.log(lines.join('\n'));
}

type Delivery = { status: EmailStatus; providerId: string | null; error: string | null };

async function sendViaResend(input: MailInput, idempotencyKey: string): Promise<Delivery> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.resendKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ from: env.mailFrom, to: [input.to], subject: input.subject, html: input.html, text: input.text }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
  if (!res.ok) {
    return { status: 'FAILED', providerId: null, error: `Resend ${res.status}: ${body.message ?? body.name ?? res.statusText}`.slice(0, 500) };
  }
  return { status: 'SENT', providerId: body.id ?? null, error: null };
}

async function sendViaSmtp(input: MailInput): Promise<Delivery> {
  const info = await transport().sendMail({ from: env.mailFrom, to: input.to, subject: input.subject, html: input.html, text: input.text });
  return { status: info.rejected?.length ? 'BOUNCED' : 'SENT', providerId: info.messageId ?? null, error: null };
}

export async function sendMail(input: MailInput): Promise<MailResult> {
  const row = await prisma.emailMessage.create({
    data: {
      collegeId: input.collegeId ?? null,
      userId: input.userId ?? null,
      to: input.to,
      subject: input.subject,
      template: input.template,
      relatedType: input.relatedType ?? null,
      relatedId: input.relatedId ?? null,
      createdAt: clock.now(),
    },
  });

  let d: Delivery = { status: 'SENT', providerId: null, error: null };

  if (simulatedBounce(input.to)) {
    d = { status: 'BOUNCED', providerId: null, error: 'Simulated bounce (.invalid address)' };
  } else if (env.mailMode === 'console') {
    printToConsole(input, 'no mail provider configured');
  } else if (!deliverable(input.to)) {
    printToConsole(input, 'recipient not in MAIL_DEV_ALLOWLIST');
  } else {
    try {
      d = env.mailMode === 'resend' ? await sendViaResend(input, row.id) : await sendViaSmtp(input);
      if (d.status === 'FAILED') logger.error({ template: input.template, error: d.error }, 'email send failed');
    } catch (err) {
      d = { status: 'FAILED', providerId: null, error: err instanceof Error ? err.message.slice(0, 500) : 'send failed' };
      logger.error({ err, template: input.template }, 'email send failed');
    }
  }
  const { status, providerId, error } = d;

  const now = clock.now();
  await prisma.emailMessage.update({
    where: { id: row.id },
    data: { status, providerId, error, sentAt: status === 'SENT' ? now : null, bouncedAt: status === 'BOUNCED' ? now : null },
  });
  return { id: row.id, status };
}
