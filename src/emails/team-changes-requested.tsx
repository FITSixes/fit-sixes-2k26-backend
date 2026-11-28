import { Button, Link, Section, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';

export interface TeamChangesRequestedEmailProps {
  captainName: string;
  teamName: string;
  division?: string;
  notes: string;
  dashboardUrl: string;
}

const DIVISION_LABELS: Record<string, string> = {
  MENS_INDUSTRY: "Men's Industry",
  WOMENS_INDUSTRY: "Women's Industry",
  MENS_UNIVERSITY: "Men's University",
  WOMENS_UNIVERSITY: "Women's University",
};

const paragraphStyle = {
  color: '#334155',
  fontSize: '15px',
  lineHeight: '24px',
  margin: '0 0 16px 0',
};

const notesCardStyle = {
  backgroundColor: '#fffbeb',
  border: '1px solid #fde68a',
  borderRadius: '8px',
  margin: '16px 0 20px 0',
  padding: '16px',
};

const notesLabelStyle = {
  color: '#92400e',
  fontSize: '12px',
  fontWeight: '700',
  letterSpacing: '0.06em',
  margin: '0 0 6px 0',
  textTransform: 'uppercase' as const,
};

const notesBodyStyle = {
  color: '#0f172a',
  fontSize: '14px',
  lineHeight: '22px',
  margin: '0',
  whiteSpace: 'pre-wrap' as const,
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
 * React Email template sent when reviewers request updates before approving a team.
 */
export function TeamChangesRequestedEmail({
  captainName,
  teamName,
  division,
  notes,
  dashboardUrl,
}: TeamChangesRequestedEmailProps) {
  const divisionLabel = division ? (DIVISION_LABELS[division] ?? division) : undefined;
  const teamSummary = divisionLabel ? `${teamName} (${divisionLabel})` : teamName;

  return createElement(
    BaseLayout,
    {
      preview: `Action required for ${teamName} — FIT Sixes 2K26`,
      heading: 'Changes requested for your team',
    },
    createElement(Text, { style: paragraphStyle }, `Hi ${captainName},`),
    createElement(
      Text,
      { style: paragraphStyle },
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
      { style: paragraphStyle },
      'Please sign in to your captain dashboard, make the requested updates (team details, squad list, or payment slip), and resubmit your team for verification.',
    ),
    createElement(
      Button,
      { href: dashboardUrl, style: buttonStyle },
      'Update & Resubmit Team',
    ),
    createElement(
      Text,
      { style: { ...paragraphStyle, marginTop: '20px' } },
      'If the button does not work, copy and paste this URL into your browser:',
    ),
    createElement(Link, { href: dashboardUrl, style: urlFallbackStyle }, dashboardUrl),
  );
}
