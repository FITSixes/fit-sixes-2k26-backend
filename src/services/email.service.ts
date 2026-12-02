import { render } from '@react-email/components';
import nodemailer, { type Transporter } from 'nodemailer';
import { createElement } from 'react';
import { Resend } from 'resend';
import { env } from '../config/env.js';
import { EmailVerificationEmail } from '../emails/email-verification.js';
import { PasswordResetEmail } from '../emails/password-reset.js';
import { TeamApprovedEmail } from '../emails/team-approved.js';
import { TeamChangesRequestedEmail } from '../emails/team-changes-requested.js';
import { TeamRejectedEmail } from '../emails/team-rejected.js';
import { TeamSubmittedEmail } from '../emails/team-submitted.js';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSendResult {
  delivered: boolean;
  provider: 'resend' | 'smtp' | 'console';
  messageId?: string;
}

let resendClient: Resend | null = null;
let smtpTransporter: Transporter | null = null;

function shouldUseResend(): boolean {
  if (env.NODE_ENV === 'test' || env.EMAIL_PROVIDER !== 'resend') {
    return false;
  }
  const key = env.RESEND_API_KEY;
  if (!key) {
    return false;
  }
  return !key.startsWith('re_test_') && key !== 're_xxxxxxxxx';
}

function shouldUseSmtp(): boolean {
  if (env.NODE_ENV === 'test' || env.EMAIL_PROVIDER !== 'smtp') {
    return false;
  }
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}

function getResendClient(): Resend {
  if (!resendClient) {
    resendClient = new Resend(env.RESEND_API_KEY);
  }
  return resendClient;
}

function getSmtpTransporter(): Transporter {
  if (!smtpTransporter) {
    const port = env.SMTP_PORT ?? 465;
    smtpTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS?.replace(/\s+/g, ''),
      },
    });
  }
  return smtpTransporter;
}

async function sendViaSmtp(input: SendEmailInput): Promise<EmailSendResult> {
  try {
    const transporter = getSmtpTransporter();
    const info = await transporter.sendMail({
      from: env.EMAIL_FROM,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });

    return {
      delivered: true,
      provider: 'smtp',
      messageId: info.messageId,
    };
  } catch (error) {
    console.error('[email:smtp] Unexpected transport error:', error);
    return { delivered: false, provider: 'smtp' };
  }
}

async function sendViaResend(input: SendEmailInput): Promise<EmailSendResult> {
  try {
    const client = getResendClient();
    const response = await client.emails.send({
      from: env.EMAIL_FROM,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });

    if (response.error) {
      console.error('[email:resend] Failed to send email:', response.error);
      return { delivered: false, provider: 'resend' };
    }

    return {
      delivered: true,
      provider: 'resend',
      messageId: response.data?.id,
    };
  } catch (error) {
    console.error('[email:resend] Unexpected transport error:', error);
    return { delivered: false, provider: 'resend' };
  }
}

/**
 * Sends a transactional email via Resend or SMTP, falling back to console logging in dev/test mode.
 * Never throws on transport failure so auth endpoints remain resilient.
 */
export async function sendEmail(input: SendEmailInput): Promise<EmailSendResult> {
  if (shouldUseResend()) {
    return sendViaResend(input);
  }

  if (shouldUseSmtp()) {
    return sendViaSmtp(input);
  }

  if (env.NODE_ENV !== 'test') {
    console.info(
      `[email:console-fallback] to=${input.to} subject="${input.subject}"\n${input.text}`,
    );
  }
  return { delivered: true, provider: 'console' };
}

function resolveFrontendUrl(path: string): string {
  return `${env.FRONTEND_URL.replace(/\/$/, '')}${path}`;
}

async function renderAndSendTemplate(
  to: string,
  subject: string,
  element: Parameters<typeof render>[0],
): Promise<EmailSendResult> {
  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true }),
  ]);

  return sendEmail({
    to,
    subject,
    html,
    text,
  });
}

/**
 * Renders and sends the email verification message containing the 24-hour verification URL.
 */
export async function sendVerificationEmail(params: {
  to: string;
  fullName: string;
  rawToken: string;
}): Promise<EmailSendResult> {
  const verificationUrl = resolveFrontendUrl(
    `/verify-email?token=${encodeURIComponent(params.rawToken)}`,
  );
  return renderAndSendTemplate(
    params.to,
    'Verify your email for FIT Sixes 2K26',
    createElement(EmailVerificationEmail, {
      fullName: params.fullName,
      verificationUrl,
      expiresInHours: 24,
    }),
  );
}

/**
 * Renders and sends the password reset message containing the 1-hour reset URL.
 */
export async function sendPasswordResetEmail(params: {
  to: string;
  fullName: string;
  rawToken: string;
}): Promise<EmailSendResult> {
  const resetUrl = resolveFrontendUrl(
    `/reset-password?token=${encodeURIComponent(params.rawToken)}`,
  );
  return renderAndSendTemplate(
    params.to,
    'Reset your FIT Sixes 2K26 password',
    createElement(PasswordResetEmail, {
      fullName: params.fullName,
      resetUrl,
      expiresInHours: 1,
    }),
  );
}

export interface TeamSubmittedEmailParams {
  to: string;
  captainName: string;
  teamName: string;
  division: string;
  dashboardUrl?: string;
}

/**
 * Renders and sends the team registration submission confirmation to the team captain.
 */
export async function sendTeamSubmittedEmail(
  params: TeamSubmittedEmailParams,
): Promise<EmailSendResult> {
  const dashboardUrl = params.dashboardUrl ?? resolveFrontendUrl('/dashboard');
  return renderAndSendTemplate(
    params.to,
    `Registration submitted for ${params.teamName} — FIT Sixes 2K26`,
    createElement(TeamSubmittedEmail, {
      captainName: params.captainName,
      teamName: params.teamName,
      division: params.division,
      dashboardUrl,
    }),
  );
}

export interface TeamApprovedEmailParams {
  to: string;
  captainName: string;
  teamName: string;
  division: string;
  registrationCode: string;
  dashboardUrl?: string;
}

/**
 * Renders and sends the team approval notification containing the official registration code.
 */
export async function sendTeamApprovedEmail(
  params: TeamApprovedEmailParams,
): Promise<EmailSendResult> {
  const dashboardUrl = params.dashboardUrl ?? resolveFrontendUrl('/dashboard');
  return renderAndSendTemplate(
    params.to,
    `${params.teamName} is approved for FIT Sixes 2K26 (${params.registrationCode})`,
    createElement(TeamApprovedEmail, {
      captainName: params.captainName,
      teamName: params.teamName,
      division: params.division,
      registrationCode: params.registrationCode,
      dashboardUrl,
    }),
  );
}

export interface TeamChangesRequestedEmailParams {
  to: string;
  captainName: string;
  teamName: string;
  division?: string;
  notes: string;
  dashboardUrl?: string;
}

/**
 * Renders and sends reviewer feedback when changes are requested before team approval.
 */
export async function sendTeamChangesRequestedEmail(
  params: TeamChangesRequestedEmailParams,
): Promise<EmailSendResult> {
  const dashboardUrl = params.dashboardUrl ?? resolveFrontendUrl('/dashboard');
  return renderAndSendTemplate(
    params.to,
    `Changes requested for ${params.teamName} — FIT Sixes 2K26`,
    createElement(TeamChangesRequestedEmail, {
      captainName: params.captainName,
      teamName: params.teamName,
      division: params.division,
      notes: params.notes,
      dashboardUrl,
    }),
  );
}

export interface TeamRejectedEmailParams {
  to: string;
  captainName: string;
  teamName: string;
  division: string;
  notes: string;
}

/**
 * Renders and sends the team rejection notice along with reviewer notes.
 */
export async function sendTeamRejectedEmail(
  params: TeamRejectedEmailParams,
): Promise<EmailSendResult> {
  return renderAndSendTemplate(
    params.to,
    `Registration update for ${params.teamName} — FIT Sixes 2K26`,
    createElement(TeamRejectedEmail, {
      captainName: params.captainName,
      teamName: params.teamName,
      division: params.division,
      notes: params.notes,
    }),
  );
}
