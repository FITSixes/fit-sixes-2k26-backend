import {
  Body,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Preview,
  Row,
  Section,
  Text,
} from '@react-email/components';
import { createElement, type ReactNode } from 'react';
import { env } from '../../config/env.js';
import { EMAIL_COLORS } from './theme.js';

export interface BaseLayoutProps {
  preview: string;
  heading: string;
  badge?: string;
  logoUrl?: string;
  children: ReactNode;
}

const mainStyle = {
  backgroundColor: EMAIL_COLORS.white,
  fontFamily:
    '"Barlow", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  margin: '0',
  padding: '24px 16px',
};

const outerCardStyle = {
  backgroundColor: EMAIL_COLORS.white,
  border: `1px solid ${EMAIL_COLORS.air}`,
  borderRadius: '14px',
  margin: '0 auto',
  maxWidth: '580px',
  overflow: 'hidden' as const,
};

const heroHeaderStyle = {
  backgroundColor: EMAIL_COLORS.night,
  backgroundImage: `linear-gradient(155deg, ${EMAIL_COLORS.nightDark} 0%, ${EMAIL_COLORS.night} 42%, ${EMAIL_COLORS.deep} 78%, ${EMAIL_COLORS.blue} 100%)`,
  borderBottom: `3px solid ${EMAIL_COLORS.sky}`,
  padding: '26px 32px 24px 32px',
};

const logoColumnStyle = {
  verticalAlign: 'middle' as const,
  width: '60px',
};

const logoImageStyle = {
  display: 'block',
  height: '44px',
  width: '53px',
};

const brandWordmarkStyle = {
  color: EMAIL_COLORS.white,
  fontSize: '18px',
  fontWeight: '800',
  letterSpacing: '0.06em',
  lineHeight: '22px',
  margin: '0',
  textTransform: 'uppercase' as const,
};

const brandYearStyle = {
  color: EMAIL_COLORS.sky,
};

const brandSubtitleStyle = {
  color: EMAIL_COLORS.ice,
  fontSize: '11px',
  fontWeight: '600',
  letterSpacing: '0.08em',
  lineHeight: '16px',
  margin: '2px 0 0 0',
  textTransform: 'uppercase' as const,
};

const badgeStyle = {
  backgroundColor: EMAIL_COLORS.ice,
  border: `1px solid ${EMAIL_COLORS.white}`,
  borderRadius: '4px',
  color: EMAIL_COLORS.night,
  display: 'inline-block',
  fontSize: '11px',
  fontWeight: '800',
  letterSpacing: '0.07em',
  lineHeight: '14px',
  margin: '18px 0 10px 0',
  padding: '4px 10px',
  textTransform: 'uppercase' as const,
};

const headingStyle = {
  color: EMAIL_COLORS.white,
  fontSize: '24px',
  fontWeight: '800',
  letterSpacing: '0.01em',
  lineHeight: '30px',
  margin: '0',
};

const bodySectionStyle = {
  backgroundColor: EMAIL_COLORS.white,
  padding: '28px 32px 24px 32px',
};

const dividerStyle = {
  borderColor: EMAIL_COLORS.air,
  margin: '28px 0 16px 0',
};

const footerPrimaryStyle = {
  color: EMAIL_COLORS.slate,
  fontSize: '12px',
  fontWeight: '600',
  lineHeight: '18px',
  margin: '0 0 4px 0',
};

const footerSecondaryStyle = {
  color: EMAIL_COLORS.slate,
  fontSize: '12px',
  lineHeight: '18px',
  margin: '0',
};

function getDefaultLogoUrl(): string {
  const base = env.CDN_BASE_URL.replace(/\/$/, '');
  return `${base}/email/fit-sixes-mark.png`;
}

/**
 * Shared React Email layout wrapper matching the FIT Sixes 2K26 web portal styling.
 */
export function BaseLayout({
  preview,
  heading,
  badge = 'Team Portal',
  logoUrl,
  children,
}: BaseLayoutProps) {
  const resolvedLogoUrl = logoUrl ?? getDefaultLogoUrl();

  return createElement(
    Html,
    null,
    createElement(Head, null),
    createElement(Preview, null, preview),
    createElement(
      Body,
      { style: mainStyle },
      createElement(
        Container,
        { style: outerCardStyle },
        createElement(
          Section,
          { style: heroHeaderStyle },
          createElement(
            Row,
            null,
            createElement(
              Column,
              { style: logoColumnStyle },
              createElement(Img, {
                src: resolvedLogoUrl,
                alt: 'FIT Sixes 2K26',
                width: 53,
                height: 44,
                style: logoImageStyle,
              }),
            ),
            createElement(
              Column,
              { style: { verticalAlign: 'middle' } },
              createElement(
                Text,
                { style: brandWordmarkStyle },
                'FIT Sixes ',
                createElement('span', { style: brandYearStyle }, '2K26'),
              ),
              createElement(
                Text,
                { style: brandSubtitleStyle },
                "University of Moratuwa · IT Faculty Students' Union",
              ),
            ),
          ),
          badge ? createElement(Text, { style: badgeStyle }, badge) : null,
          createElement(
            Heading,
            { style: badge ? headingStyle : { ...headingStyle, marginTop: '16px' } },
            heading,
          ),
        ),
        createElement(
          Section,
          { style: bodySectionStyle },
          children,
          createElement(Hr, { style: dividerStyle }),
          createElement(
            Text,
            { style: footerPrimaryStyle },
            "IT Faculty Students' Union · University of Moratuwa",
          ),
          createElement(
            Text,
            { style: footerSecondaryStyle },
            'Official FIT Sixes 2K26 notification. If you did not expect this email, you can safely ignore it.',
          ),
        ),
      ),
    ),
  );
}
