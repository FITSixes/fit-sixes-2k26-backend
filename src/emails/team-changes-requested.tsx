import { Button, Link, Section, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';
import { EMAIL_COLORS, EMAIL_STYLES, formatDivisionLabel } from './components/theme.js';

export interface TeamChangesRequestedEmailProps {
  captainName: string;
  teamName: string;
  division?: string;
  notes: string;
  dashboardUrl: string;
}

const notesCardStyle = {
  ...EMAIL_STYLES.infoCard,
};

const notesLabelStyle = {
  color: EMAIL_COLORS.status.changesText,
  fontSize: '12px',
  fontWeight: '700',
  letterSpacing: '0.06em',
  margin: '0 0 6px 0',
  textTransform: 'uppercase' as const,
};

const notesBodyStyle = {
  color: EMAIL_COLORS.text,
  fontSize: '14px',
  lineHeight: '22px',
  margin: '0',
  whiteSpace: 'pre-wrap' as const,
};

/**
 * React Email template sent when reviewers request updates before approving a team.
 */
export function TeamChangesRequestedEmail({
  captainName,
  teamName,
  division,
  notes,
  dashboardUrl,
}: TeamChangesRequestedEmailProps) {
  const divisionLabel = division ? formatDivisionLabel(division) : undefined;
  const teamSummary = divisionLabel ? `${teamName} (${divisionLabel})` : teamName;

  return createElement(
    BaseLayout,
    {
      preview: `Action required for ${teamName} — FIT Sixes 2K26`,
      heading: 'Changes requested for your team',
      badge: 'Changes Requested',
    },
    createElement(Text, { style: EMAIL_STYLES.paragraph }, `Hi ${captainName},`),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
      `The FIT Sixes 2K26 verification committee reviewed your registration for ${teamSummary} and requested the following updates before your team can be approved:`,
    ),
    createElement(
      Section,
      { style: notesCardStyle },
      createElement(Text, { style: notesLabelStyle }, 'Reviewer Notes'),
      createElement(Text, { style: notesBodyStyle }, notes),
    ),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
      'Please sign in to your captain dashboard, make the requested updates (team details, squad list, or payment slip), and resubmit your team for verification.',
    ),
    createElement(
      Button,
      { href: dashboardUrl, style: EMAIL_STYLES.primaryButton },
      'Update & Resubmit Team',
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
