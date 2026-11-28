import { render } from '@react-email/components';
import { createElement } from 'react';
import { Resend } from 'resend';
import { env } from '../config/env.js';
import { EmailVerificationEmail } from '../emails/email-verification.js';
import { PasswordResetEmail } from '../emails/password-reset.js';

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailSendResult {
  delivered: boolean;
  provider: 'resend' | 'console';
  messageId?: string;
}

let resendClient: Resend | null = null;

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

function getResendClient(): Resend {
  if (!resendClient) {
    resendClient = new Resend(env.RESEND_API_KEY);
  }
  return resendClient;
}

/**
 * Sends a transactional email via Resend or falls back to console logging in dev/test mode.
 * Never throws on transport failure so auth endpoints remain resilient.
 */
export async function sendEmail(input: SendEmailInput): Promise<EmailSendResult> {
  if (!shouldUseResend()) {
    if (env.NODE_ENV !== 'test') {
      console.info(
        `[email:console-fallback] to=${input.to} subject="${input.subject}"\n${input.text}`,
      );
    }
    return { delivered: true, provider: 'console' };
  }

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
 * Renders and sends the email verification message containing the 24-hour verification URL.
 */
export async function sendVerificationEmail(params: {
  to: string;
  fullName: string;
  rawToken: string;
}): Promise<EmailSendResult> {
  const verificationUrl = `${env.FRONTEND_URL.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(params.rawToken)}`;
  const element = createElement(EmailVerificationEmail, {
    fullName: params.fullName,
    verificationUrl,
    expiresInHours: 24,
  });

  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true }),
  ]);

  return sendEmail({
    to: params.to,
    subject: 'Verify your email for FIT Sixes 2K26',
    html,
    text,
  });
}

/**
 * Renders and sends the password reset message containing the 1-hour reset URL.
 */
export async function sendPasswordResetEmail(params: {
  to: string;
  fullName: string;
  rawToken: string;
}): Promise<EmailSendResult> {
  const resetUrl = `${env.FRONTEND_URL.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(params.rawToken)}`;
  const element = createElement(PasswordResetEmail, {
    fullName: params.fullName,
    resetUrl,
    expiresInHours: 1,
  });

  const [html, text] = await Promise.all([
    render(element),
    render(element, { plainText: true }),
  ]);

  return sendEmail({
    to: params.to,
    subject: 'Reset your FIT Sixes 2K26 password',
    html,
    text,
  });
}
