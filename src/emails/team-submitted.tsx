import { Button, Link, Section, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';

export interface TeamSubmittedEmailProps {
  captainName: string;
  teamName: string;
  division: string;
  dashboardUrl?: string;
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

const summaryBoxStyle = {
  backgroundColor: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: '8px',
  margin: '16px 0 20px 0',
  padding: '16px',
};

const summaryRowStyle = {
  color: '#0f172a',
  fontSize: '14px',
  lineHeight: '22px',
  margin: '0 0 6px 0',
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
 * React Email template sent to team captains when a registration is submitted for verification.
 */
export function TeamSubmittedEmail({
  captainName,
  teamName,
  division,
  dashboardUrl,
}: TeamSubmittedEmailProps) {
  const divisionLabel = DIVISION_LABELS[division] ?? division;

  return createElement(
    BaseLayout,
    {
      preview: `Registration submitted for ${teamName} — FIT Sixes 2K26`,
      heading: 'Team registration submitted',
    },
    createElement(Text, { style: paragraphStyle }, `Hi ${captainName},`),
    createElement(
      Text,
      { style: paragraphStyle },
      `Your registration for ${teamName} has been submitted and is currently pending verification by the FIT Sixes 2K26 organizing committee.`,
    ),
    createElement(
      Section,
      { style: summaryBoxStyle },
      createElement(Text, { style: summaryRowStyle }, `Team: ${teamName}`),
      createElement(Text, { style: summaryRowStyle }, `Division: ${divisionLabel}`),
      createElement(
        Text,
        { style: { ...summaryRowStyle, margin: '0' } },
        'Status: Pending Verification',
      ),
    ),
    createElement(
      Text,
      { style: paragraphStyle },
      'Our committee will review your squad list and payment slip shortly. You will receive another email once your registration is approved or if any updates are needed.',
    ),
    dashboardUrl
      ? createElement(
          Section,
          null,
          createElement(
            Button,
            { href: dashboardUrl, style: buttonStyle },
            'View Team Status',
          ),
          createElement(
            Text,
            { style: { ...paragraphStyle, marginTop: '20px' } },
            'If the button does not work, copy and paste this URL into your browser:',
          ),
          createElement(Link, { href: dashboardUrl, style: urlFallbackStyle }, dashboardUrl),
        )
      : null,
  );
}
