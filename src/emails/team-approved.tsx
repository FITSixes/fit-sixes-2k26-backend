import { Button, Link, Section, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';
import { EMAIL_COLORS, EMAIL_STYLES, formatDivisionLabel } from './components/theme.js';

export interface TeamApprovedEmailProps {
  captainName: string;
  teamName: string;
  division: string;
  registrationCode: string;
  dashboardUrl: string;
}

const codeCardStyle = {
  ...EMAIL_STYLES.infoCard,
};

const codeLabelStyle = {
  color: EMAIL_COLORS.status.approvedText,
  fontSize: '12px',
  fontWeight: '700',
  letterSpacing: '0.06em',
  margin: '0 0 4px 0',
  textTransform: 'uppercase' as const,
};

const codeValueStyle = {
  color: EMAIL_COLORS.night,
  fontSize: '24px',
  fontWeight: '800',
  letterSpacing: '0.04em',
  margin: '0 0 8px 0',
};

const metaStyle = {
  color: EMAIL_COLORS.text,
  fontSize: '14px',
  lineHeight: '20px',
  margin: '0',
};

/**
 * React Email template sent to team captains when their registration is approved.
 */
export function TeamApprovedEmail({
  captainName,
  teamName,
  division,
  registrationCode,
  dashboardUrl,
}: TeamApprovedEmailProps) {
  const divisionLabel = formatDivisionLabel(division);

  return createElement(
    BaseLayout,
    {
      preview: `${teamName} is approved for FIT Sixes 2K26 (${registrationCode})`,
      heading: 'Team registration approved',
      badge: 'Approved',
    },
    createElement(Text, { style: EMAIL_STYLES.paragraph }, `Hi ${captainName},`),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
      `Congratulations! Your team ${teamName} (${divisionLabel}) has been verified and officially approved for FIT Sixes 2K26.`,
    ),
    createElement(
      Section,
      { style: codeCardStyle },
      createElement(Text, { style: codeLabelStyle }, 'Official Registration Code'),
      createElement(Text, { style: codeValueStyle }, registrationCode),
      createElement(
        Text,
        { style: metaStyle },
        `Team: ${teamName} • Division: ${divisionLabel}`,
      ),
    ),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
      'Please keep your registration code handy for tournament check-in and committee correspondence.',
    ),
    createElement(
      Button,
      { href: dashboardUrl, style: EMAIL_STYLES.primaryButton },
      'Open Captain Dashboard',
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
  );
}
