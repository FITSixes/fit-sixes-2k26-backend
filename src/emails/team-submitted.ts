import { Button, Link, Section, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';
import { EMAIL_COLORS, EMAIL_STYLES, formatDivisionLabel } from './components/theme.js';

export interface TeamSubmittedEmailProps {
  captainName: string;
  teamName: string;
  division: string;
  dashboardUrl?: string;
}

const summaryRowStyle = {
  color: EMAIL_COLORS.text,
  fontSize: '14px',
  fontWeight: '600',
  lineHeight: '22px',
  margin: '0 0 6px 0',
};

const statusPillStyle = {
  color: EMAIL_COLORS.status.pendingText,
  fontSize: '14px',
  fontWeight: '700',
  lineHeight: '22px',
  margin: '0',
};

/**
 * React Email template sent to team captains when a registration is submitted for verification.
 */
export function TeamSubmittedEmail({
  captainName,
  teamName,
  division,
  dashboardUrl,
}: TeamSubmittedEmailProps) {
  const divisionLabel = formatDivisionLabel(division);

  return createElement(
    BaseLayout,
    {
      preview: `Registration submitted for ${teamName} — FIT Sixes 2K26`,
      heading: 'Team registration submitted',
      badge: 'Registration Submitted',
    },
    createElement(Text, { style: EMAIL_STYLES.paragraph }, `Hi ${captainName},`),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
      `Your registration for ${teamName} has been submitted and is currently pending verification by the FIT Sixes 2K26 organizing committee.`,
    ),
    createElement(
      Section,
      { style: EMAIL_STYLES.infoCard },
      createElement(Text, { style: summaryRowStyle }, `Team: ${teamName}`),
      createElement(Text, { style: summaryRowStyle }, `Division: ${divisionLabel}`),
      createElement(Text, { style: statusPillStyle }, 'Status: Pending Verification'),
    ),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
      'Our committee will review your squad list and payment slip shortly. You will receive another email once your registration is approved or if any updates are needed.',
    ),
    dashboardUrl
      ? createElement(
          Section,
          null,
          createElement(
            Button,
            { href: dashboardUrl, style: EMAIL_STYLES.primaryButton },
            'View Team Status',
          ),
          createElement(
            Text,
            { style: EMAIL_STYLES.fallbackLabel },
            'If the button does not work, copy and paste this URL into your browser:',
          ),
          createElement(
            Link,
            { href: dashboardUrl, style: EMAIL_STYLES.fallbackUrl },
            dashboardUrl,
          ),
        )
      : null,
  );
}
