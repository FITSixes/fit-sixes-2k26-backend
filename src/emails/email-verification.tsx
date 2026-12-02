import { Button, Link, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';
import { EMAIL_STYLES } from './components/theme.js';

export interface EmailVerificationProps {
  fullName: string;
  verificationUrl: string;
  expiresInHours?: number;
}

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
      badge: 'Account Security',
    },
    createElement(Text, { style: EMAIL_STYLES.paragraph }, `Hi ${fullName},`),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
      'Thank you for registering for FIT Sixes 2K26. Please confirm your email address using the button below before submitting your team registration.',
    ),
    createElement(
      Button,
      { href: verificationUrl, style: EMAIL_STYLES.primaryButton },
      'Verify Email Address',
    ),
    createElement(
      Text,
      { style: { ...EMAIL_STYLES.paragraph, marginTop: '20px' } },
      `This verification link will expire in ${expiresInHours} hours.`,
    ),
    createElement(
      Text,
      { style: EMAIL_STYLES.fallbackLabel },
      'If the button does not work, copy and paste this URL into your browser:',
    ),
    createElement(
      Link,
      { href: verificationUrl, style: EMAIL_STYLES.fallbackUrl },
      verificationUrl,
    ),
  );
}
