/**
 * Shared design tokens and inline styles matching the FIT Sixes 2K26 Next.js frontend.
 */
export const EMAIL_COLORS = {
  nightDark: '#020b1b',
  night: '#04162e',
  deep: '#072a52',
  blue: '#0c5fa8',
  azure: '#0b7fd1',
  ocean: '#0a6fb8',
  sky: '#58c7f7',
  ice: '#c9f1ff',
  air: '#bfe9ff',
  pale: '#eaf7ff',
  line: '#2c9be0',
  text: '#083a63',
  slate: '#47708f',
  white: '#ffffff',
  status: {
    approvedBg: '#ecfdf5',
    approvedBorder: '#6ee7b7',
    approvedText: '#065f46',
    pendingBg: '#fffbeb',
    pendingBorder: '#fcd34d',
    pendingText: '#92400e',
    changesBg: '#fff7ed',
    changesBorder: '#fdba74',
    changesText: '#9a3412',
    rejectedBg: '#fff1f2',
    rejectedBorder: '#fda4af',
    rejectedText: '#9f1239',
  },
} as const;

export const EMAIL_STYLES = {
  paragraph: {
    color: EMAIL_COLORS.text,
    fontSize: '15px',
    lineHeight: '24px',
    margin: '0 0 16px 0',
  },
  mutedText: {
    color: EMAIL_COLORS.slate,
    fontSize: '14px',
    lineHeight: '22px',
    margin: '0 0 14px 0',
  },
  primaryButton: {
    backgroundColor: EMAIL_COLORS.azure,
    border: `1px solid ${EMAIL_COLORS.ocean}`,
    borderRadius: '8px',
    color: EMAIL_COLORS.white,
    display: 'inline-block',
    fontSize: '15px',
    fontWeight: '700',
    lineHeight: '20px',
    padding: '13px 26px',
    textDecoration: 'none',
  },
  fallbackLabel: {
    color: EMAIL_COLORS.slate,
    fontSize: '13px',
    lineHeight: '20px',
    margin: '20px 0 6px 0',
  },
  fallbackUrl: {
    color: EMAIL_COLORS.azure,
    fontSize: '13px',
    lineHeight: '20px',
    wordBreak: 'break-all' as const,
  },
  infoCard: {
    borderBottom: `1px solid ${EMAIL_COLORS.air}`,
    borderTop: `1px solid ${EMAIL_COLORS.air}`,
    margin: '16px 0 20px 0',
    padding: '14px 0',
  },
} as const;

const DIVISION_LABELS: Record<string, string> = {
  MENS_INDUSTRY: "Men's Industry",
  WOMENS_INDUSTRY: "Women's Industry",
  MENS_UNIVERSITY: "Men's University",
  WOMENS_UNIVERSITY: "Women's University",
};

export function formatDivisionLabel(division: string): string {
  return DIVISION_LABELS[division] ?? division;
}
