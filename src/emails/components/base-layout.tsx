import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from '@react-email/components';
import { createElement, type ReactNode } from 'react';

export interface BaseLayoutProps {
  preview: string;
  heading: string;
  children: ReactNode;
}

const mainStyle = {
  backgroundColor: '#f4f6f8',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  padding: '32px 16px',
};

const containerStyle = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '10px',
  margin: '0 auto',
  maxWidth: '560px',
  padding: '32px',
};

const brandStyle = {
  color: '#0f172a',
  fontSize: '13px',
  fontWeight: '700',
  letterSpacing: '0.08em',
  margin: '0 0 8px 0',
  textTransform: 'uppercase' as const,
};

const headingStyle = {
  color: '#0f172a',
  fontSize: '22px',
  fontWeight: '700',
  lineHeight: '28px',
  margin: '0 0 20px 0',
};

const dividerStyle = {
  borderColor: '#e2e8f0',
  margin: '24px 0 16px 0',
};

const footerStyle = {
  color: '#64748b',
  fontSize: '12px',
  lineHeight: '18px',
  margin: '0',
};

/**
 * Shared React Email layout wrapper for FIT Sixes 2K26 transactional emails.
 */
export function BaseLayout({ preview, heading, children }: BaseLayoutProps) {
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
        { style: containerStyle },
        createElement(
          Section,
          null,
          createElement(Text, { style: brandStyle }, 'FIT Sixes 2K26'),
          createElement(Heading, { style: headingStyle }, heading),
          children,
          createElement(Hr, { style: dividerStyle }),
          createElement(
            Text,
            { style: footerStyle },
            "IT Faculty Students' Union, University of Moratuwa. If you did not expect this email, you can safely ignore it.",
          ),
        ),
      ),
    ),
  );
}
