import { Button, Link, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';

export interface EmailVerificationProps {
  fullName: string;
  verificationUrl: string;
  expiresInHours?: number;
}

const paragraphStyle = {
  color: '#334155',
  fontSize: '15px',
  lineHeight: '24px',
  margin: '0 0 16px 0',
};

const buttonStyle = {
  backgroundColor: '#0f766e',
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
 * React Email template for verifying a newly registered FIT Sixes 2K26 account.
 */
export function EmailVerificationEmail({
  fullName,
  verificationUrl,
  expiresInHours = 24,
}: EmailVerificationProps) {
  return createElement(
    BaseLayout,
    {
      preview: 'Verify your email address for FIT Sixes 2K26',
      heading: 'Verify your email address',
    },
    createElement(Text, { style: paragraphStyle }, `Hi ${fullName},`),
    createElement(
      Text,
      { style: paragraphStyle },
      'Thank you for registering for FIT Sixes 2K26. Please confirm your email address using the button below before submitting your team registration.',
    ),
    createElement(
      Button,
      { href: verificationUrl, style: buttonStyle },
      'Verify Email Address',
    ),
    createElement(
      Text,
      { style: { ...paragraphStyle, marginTop: '20px' } },
      `This verification link will expire in ${expiresInHours} hours.`,
    ),
    createElement(
      Text,
      { style: paragraphStyle },
      'If the button does not work, copy and paste this URL into your browser:',
    ),
    createElement(Link, { href: verificationUrl, style: urlFallbackStyle }, verificationUrl),
  );
}
