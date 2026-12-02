import { Button, Link, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';
import { EMAIL_STYLES } from './components/theme.js';

export interface PasswordResetEmailProps {
  fullName: string;
  resetUrl: string;
  expiresInHours?: number;
}

/**
 * React Email template for password reset requests.
 */
export function PasswordResetEmail({
  fullName,
  resetUrl,
  expiresInHours = 1,
}: PasswordResetEmailProps) {
  return createElement(
    BaseLayout,
    {
      preview: 'Reset your FIT Sixes 2K26 password',
      heading: 'Reset your password',
      badge: 'Account Security',
    },
    createElement(Text, { style: EMAIL_STYLES.paragraph }, `Hi ${fullName},`),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
      'We received a request to reset your FIT Sixes 2K26 account password. Use the button below to choose a new password.',
    ),
    createElement(
      Button,
      { href: resetUrl, style: EMAIL_STYLES.primaryButton },
      'Reset Password',
    ),
    createElement(
      Text,
      { style: { ...EMAIL_STYLES.paragraph, marginTop: '20px' } },
      `This password reset link will expire in ${expiresInHours} hour${expiresInHours === 1 ? '' : 's'}. Completing a reset revokes all active sessions.`,
    ),
    createElement(
      Text,
      { style: EMAIL_STYLES.fallbackLabel },
      'If the button does not work, copy and paste this URL into your browser:',
    ),
    createElement(Link, { href: resetUrl, style: EMAIL_STYLES.fallbackUrl }, resetUrl),
  );
}
