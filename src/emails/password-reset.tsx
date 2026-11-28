import { Button, Link, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';

export interface PasswordResetEmailProps {
  fullName: string;
  resetUrl: string;
  expiresInHours?: number;
}

const paragraphStyle = {
  color: '#334155',
  fontSize: '15px',
  lineHeight: '24px',
  margin: '0 0 16px 0',
};

const buttonStyle = {
  backgroundColor: '#0f172a',
  borderRadius: '6px',
  color: '#ffffff',
  display: 'inline-block',
  fontSize: '15px',
  fontWeight: '600',
  padding: '12px 24px',
  textDecoration: 'none',
};

const urlFallbackStyle = {
  color: '#0f766e',
  fontSize: '13px',
  wordBreak: 'break-all' as const,
};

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
    },
    createElement(Text, { style: paragraphStyle }, `Hi ${fullName},`),
    createElement(
      Text,
      { style: paragraphStyle },
      'We received a request to reset your FIT Sixes 2K26 account password. Use the button below to choose a new password.',
    ),
    createElement(Button, { href: resetUrl, style: buttonStyle }, 'Reset Password'),
    createElement(
      Text,
      { style: { ...paragraphStyle, marginTop: '20px' } },
      `This password reset link will expire in ${expiresInHours} hour${expiresInHours === 1 ? '' : 's'}. Completing a reset revokes all active sessions.`,
    ),
    createElement(
      Text,
      { style: paragraphStyle },
      'If the button does not work, copy and paste this URL into your browser:',
    ),
    createElement(Link, { href: resetUrl, style: urlFallbackStyle }, resetUrl),
  );
}
