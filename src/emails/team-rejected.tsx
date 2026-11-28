import { Section, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';

export interface TeamRejectedEmailProps {
  captainName: string;
  teamName: string;
  division: string;
  notes: string;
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
  backgroundColor: '#fef2f2',
  border: '1px solid #fecaca',
  borderRadius: '8px',
  margin: '16px 0 20px 0',
  padding: '16px',
};

const notesLabelStyle = {
  color: '#991b1b',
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

/**
 * React Email template sent to team captains when a team registration is rejected.
 */
export function TeamRejectedEmail({
  captainName,
  teamName,
  division,
  notes,
}: TeamRejectedEmailProps) {
  const divisionLabel = DIVISION_LABELS[division] ?? division;

  return createElement(
    BaseLayout,
    {
      preview: `Registration update for ${teamName} — FIT Sixes 2K26`,
      heading: 'Team registration not approved',
    },
    createElement(Text, { style: paragraphStyle }, `Hi ${captainName},`),
    createElement(
      Text,
      { style: paragraphStyle },
      `We regret to inform you that the registration for ${teamName} (${divisionLabel}) was not approved by the FIT Sixes 2K26 verification committee.`,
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
      "If you believe this decision was made in error or require clarification regarding eligibility or payment verification, please contact the IT Faculty Students' Union organizing committee.",
    ),
  );
}
