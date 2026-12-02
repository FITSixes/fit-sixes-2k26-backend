import { Section, Text } from '@react-email/components';
import { createElement } from 'react';
import { BaseLayout } from './components/base-layout.js';
import { EMAIL_COLORS, EMAIL_STYLES, formatDivisionLabel } from './components/theme.js';

export interface TeamRejectedEmailProps {
  captainName: string;
  teamName: string;
  division: string;
  notes: string;
}

const notesCardStyle = {
  ...EMAIL_STYLES.infoCard,
};

const notesLabelStyle = {
  color: EMAIL_COLORS.status.rejectedText,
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
 * React Email template sent to team captains when a team registration is rejected.
 */
export function TeamRejectedEmail({
  captainName,
  teamName,
  division,
  notes,
}: TeamRejectedEmailProps) {
  const divisionLabel = formatDivisionLabel(division);

  return createElement(
    BaseLayout,
    {
      preview: `Registration update for ${teamName} — FIT Sixes 2K26`,
      heading: 'Team registration not approved',
      badge: 'Registration Update',
    },
    createElement(Text, { style: EMAIL_STYLES.paragraph }, `Hi ${captainName},`),
    createElement(
      Text,
      { style: EMAIL_STYLES.paragraph },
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
      { style: EMAIL_STYLES.paragraph },
      "If you believe this decision was made in error or require clarification regarding eligibility or payment verification, please contact the IT Faculty Students' Union organizing committee.",
    ),
  );
}
