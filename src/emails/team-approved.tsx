import { Button, Link, Section, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';

export interface TeamApprovedEmailProps {
  captainName: string;
  teamName: string;
  division: string;
  registrationCode: string;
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

const codeCardStyle = {
  backgroundColor: '#f0fdfa',
  border: '1px solid #99f6e4',
  borderRadius: '8px',
  margin: '16px 0 20px 0',
  padding: '16px',
};

const codeLabelStyle = {
  color: '#0f766e',
  fontSize: '12px',
  fontWeight: '700',
  letterSpacing: '0.06em',
  margin: '0 0 4px 0',
  textTransform: 'uppercase' as const,
};

const codeValueStyle = {
  color: '#0f172a',
  fontSize: '22px',
  fontWeight: '700',
  letterSpacing: '0.04em',
  margin: '0 0 8px 0',
};

const metaStyle = {
  color: '#334155',
  fontSize: '14px',
  lineHeight: '20px',
  margin: '0',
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
 * React Email template sent to team captains when their registration is approved.
 */
export function TeamApprovedEmail({
  captainName,
  teamName,
  division,
  registrationCode,
  dashboardUrl,
}: TeamApprovedEmailProps) {
  const divisionLabel = DIVISION_LABELS[division] ?? division;

  return createElement(
    BaseLayout,
    {
      preview: `${teamName} is approved for FIT Sixes 2K26 (${registrationCode})`,
      heading: 'Team registration approved',
    },
    createElement(Text, { style: paragraphStyle }, `Hi ${captainName},`),
    createElement(
      Text,
      { style: paragraphStyle },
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
      { style: paragraphStyle },
      'Please keep your registration code handy for tournament check-in and committee correspondence.',
    ),
    createElement(
      Button,
      { href: dashboardUrl, style: buttonStyle },
      'Open Captain Dashboard',
    ),
    createElement(
      Text,
      { style: { ...paragraphStyle, marginTop: '20px' } },
      'If the button does not work, copy and paste this URL into your browser:',
    ),
    createElement(Link, { href: dashboardUrl, style: urlFallbackStyle }, dashboardUrl),
  );
}
