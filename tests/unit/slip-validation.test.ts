import { render } from '@react-email/components';
import { fileTypeFromBuffer } from 'file-type';
import { createElement } from 'react';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { UPLOAD_LIMITS } from '../../src/config/constants.js';
import { TeamApprovedEmail } from '../../src/emails/team-approved.js';
import { TeamChangesRequestedEmail } from '../../src/emails/team-changes-requested.js';
import { TeamRejectedEmail } from '../../src/emails/team-rejected.js';
import { TeamSubmittedEmail } from '../../src/emails/team-submitted.js';
import { ValidationError } from '../../src/lib/errors.js';
import {
  sendTeamApprovedEmail,
  sendTeamChangesRequestedEmail,
  sendTeamRejectedEmail,
  sendTeamSubmittedEmail,
} from '../../src/services/email.service.js';
import { validateAndCleanPaymentSlip } from '../../src/services/image.service.js';

async function createRasterWithExif(
  format: 'jpeg' | 'png' | 'webp',
  options: { width?: number; height?: number; orientation?: number } = {},
): Promise<Buffer> {
  const width = options.width ?? 120;
  const height = options.height ?? 80;
  const base = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 24, g: 112, b: 184 },
    },
  });

  const formatted =
    format === 'jpeg'
      ? base.jpeg({ quality: 90 })
      : format === 'png'
        ? base.png()
        : base.webp({ quality: 90 });

  return formatted
    .withMetadata({
      ...(options.orientation ? { orientation: options.orientation } : {}),
      exif: {
        IFD0: {
          Make: 'SlipCamera',
          Model: 'TestPhone-X',
        },
      },
    })
    .toBuffer();
}

describe('payment slip magic-byte validation & EXIF stripping', () => {
  it('accepts JPEG, auto-orients, strips EXIF, and preserves image/jpeg', async () => {
    const input = await createRasterWithExif('jpeg', {
      width: 120,
      height: 80,
      orientation: 6,
    });
    const inputMeta = await sharp(input).metadata();
    expect(inputMeta.exif).toBeDefined();
    expect(inputMeta.orientation).toBe(6);

    const result = await validateAndCleanPaymentSlip(input);

    expect(result.mimeType).toBe('image/jpeg');
    expect(result.extension).toBe('jpg');
    expect(result.sizeBytes).toBe(result.buffer.length);

    const detected = await fileTypeFromBuffer(result.buffer);
    expect(detected?.mime).toBe('image/jpeg');

    const outputMeta = await sharp(result.buffer).metadata();
    expect(outputMeta.width).toBe(80);
    expect(outputMeta.height).toBe(120);
    expect(outputMeta.exif).toBeUndefined();
    expect(outputMeta.orientation).toBeUndefined();
  });

  it('accepts PNG, strips EXIF metadata, and preserves image/png', async () => {
    const input = await createRasterWithExif('png');
    const inputMeta = await sharp(input).metadata();
    expect(inputMeta.exif).toBeDefined();

    const result = await validateAndCleanPaymentSlip(input);

    expect(result.mimeType).toBe('image/png');
    expect(result.extension).toBe('png');
    expect(result.sizeBytes).toBe(result.buffer.length);

    const detected = await fileTypeFromBuffer(result.buffer);
    expect(detected?.mime).toBe('image/png');

    const outputMeta = await sharp(result.buffer).metadata();
    expect(outputMeta.exif).toBeUndefined();
  });

  it('accepts WebP, strips EXIF metadata, and preserves image/webp', async () => {
    const input = await createRasterWithExif('webp');
    const inputMeta = await sharp(input).metadata();
    expect(inputMeta.exif).toBeDefined();

    const result = await validateAndCleanPaymentSlip(input);

    expect(result.mimeType).toBe('image/webp');
    expect(result.extension).toBe('webp');
    expect(result.sizeBytes).toBe(result.buffer.length);

    const detected = await fileTypeFromBuffer(result.buffer);
    expect(detected?.mime).toBe('image/webp');

    const outputMeta = await sharp(result.buffer).metadata();
    expect(outputMeta.exif).toBeUndefined();
  });

  it('accepts valid PDF files and returns buffer untouched', async () => {
    const pdfBuffer = Buffer.from(
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
      'utf8',
    );

    const result = await validateAndCleanPaymentSlip(pdfBuffer);

    expect(result.mimeType).toBe('application/pdf');
    expect(result.extension).toBe('pdf');
    expect(result.sizeBytes).toBe(pdfBuffer.length);
    expect(Buffer.compare(result.buffer, pdfBuffer)).toBe(0);
  });

  it('rejects empty buffers with ValidationError', async () => {
    await expect(validateAndCleanPaymentSlip(Buffer.alloc(0))).rejects.toThrow(ValidationError);
  });

  it('rejects Windows PE executables, ELF binaries, SVGs, and plain text spoofed payloads', async () => {
    // PE/MZ executable header
    const peExecutable = Buffer.from([
      0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00,
      0x04, 0x00, 0x00, 0x00, 0xff, 0xff, 0x00, 0x00,
    ]);
    await expect(validateAndCleanPaymentSlip(peExecutable)).rejects.toThrow(ValidationError);

    // ELF executable header
    const elfExecutable = Buffer.from([
      0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00,
      0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
    ]);
    await expect(validateAndCleanPaymentSlip(elfExecutable)).rejects.toThrow(ValidationError);

    // SVG markup (allowed for CMS logos, disallowed for payment slips)
    const svgBuffer = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      'utf8',
    );
    await expect(validateAndCleanPaymentSlip(svgBuffer)).rejects.toThrow(ValidationError);

    // Plain text spoofed as image/pdf
    const plainText = Buffer.from('fake-bank-slip-not-an-image', 'utf8');
    await expect(validateAndCleanPaymentSlip(plainText)).rejects.toThrow(ValidationError);
  });

  it('rejects corrupt image headers matching raster magic bytes', async () => {
    const truncatedJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    await expect(validateAndCleanPaymentSlip(truncatedJpeg)).rejects.toThrow(ValidationError);
  });

  it('rejects payloads exceeding 5 MB SLIP_MAX_BYTES with 413 PAYLOAD_TOO_LARGE', async () => {
    const oversizedPdf = Buffer.concat([
      Buffer.from('%PDF-1.4\n', 'utf8'),
      Buffer.alloc(UPLOAD_LIMITS.SLIP_MAX_BYTES, 0x20),
    ]);

    expect(oversizedPdf.length).toBeGreaterThan(UPLOAD_LIMITS.SLIP_MAX_BYTES);

    await expect(validateAndCleanPaymentSlip(oversizedPdf)).rejects.toMatchObject({
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
    });
  });
});

describe('phase 2 registration email templates & senders', () => {
  it('renders all 4 React Email templates with expected team registration details', async () => {
    const submittedHtml = await render(
      createElement(TeamSubmittedEmail, {
        captainName: 'Kasun Perera',
        teamName: 'Moratuwa Strikers',
        division: 'MENS_UNIVERSITY',
        dashboardUrl: 'http://localhost:3000/dashboard',
      }),
    );
    expect(submittedHtml).toContain('Kasun Perera');
    expect(submittedHtml).toContain('Moratuwa Strikers');
    expect(submittedHtml).toContain("Men&#x27;s University");
    expect(submittedHtml).toContain('Pending Verification');

    const approvedHtml = await render(
      createElement(TeamApprovedEmail, {
        captainName: 'Kasun Perera',
        teamName: 'Moratuwa Strikers',
        division: 'MENS_INDUSTRY',
        registrationCode: 'FS26-MI-014',
        dashboardUrl: 'http://localhost:3000/dashboard',
      }),
    );
    expect(approvedHtml).toContain('FS26-MI-014');
    expect(approvedHtml).toContain('Moratuwa Strikers');
    expect(approvedHtml).toContain('http://localhost:3000/dashboard');

    const changesHtml = await render(
      createElement(TeamChangesRequestedEmail, {
        captainName: 'Nimali Silva',
        teamName: 'Colombo Sparks',
        division: 'WOMENS_INDUSTRY',
        notes: 'Payment slip image is blurry. Please upload a clearer copy.',
        dashboardUrl: 'http://localhost:3000/dashboard',
      }),
    );
    expect(changesHtml).toContain('Colombo Sparks');
    expect(changesHtml).toContain('Payment slip image is blurry. Please upload a clearer copy.');
    expect(changesHtml).toContain('http://localhost:3000/dashboard');

    const rejectedHtml = await render(
      createElement(TeamRejectedEmail, {
        captainName: 'Ruwan Fernando',
        teamName: 'Invalid Eleven',
        division: 'WOMENS_UNIVERSITY',
        notes: 'Duplicate players detected across submitted squads.',
      }),
    );
    expect(rejectedHtml).toContain('Invalid Eleven');
    expect(rejectedHtml).toContain('Duplicate players detected across submitted squads.');
  });

  it('renders plain text variants and dispatches all 4 team registration emails via console fallback in test mode', async () => {
    const submittedText = await render(
      createElement(TeamSubmittedEmail, {
        captainName: 'Kasun Perera',
        teamName: 'Moratuwa Strikers',
        division: 'MENS_UNIVERSITY',
      }),
      { plainText: true },
    );
    expect(submittedText).toContain('Moratuwa Strikers');
    expect(submittedText).toContain('Pending Verification');

    const submittedRes = await sendTeamSubmittedEmail({
      to: 'captain@fitsixes.lk',
      captainName: 'Kasun Perera',
      teamName: 'Moratuwa Strikers',
      division: 'MENS_UNIVERSITY',
    });
    expect(submittedRes).toEqual({ delivered: true, provider: 'console' });

    const approvedRes = await sendTeamApprovedEmail({
      to: 'captain@fitsixes.lk',
      captainName: 'Kasun Perera',
      teamName: 'Moratuwa Strikers',
      division: 'MENS_INDUSTRY',
      registrationCode: 'FS26-MI-014',
    });
    expect(approvedRes).toEqual({ delivered: true, provider: 'console' });

    const changesRes = await sendTeamChangesRequestedEmail({
      to: 'captain@fitsixes.lk',
      captainName: 'Nimali Silva',
      teamName: 'Colombo Sparks',
      division: 'WOMENS_INDUSTRY',
      notes: 'Please re-upload slip.',
      dashboardUrl: 'http://localhost:3000/dashboard/teams/123',
    });
    expect(changesRes).toEqual({ delivered: true, provider: 'console' });

    const rejectedRes = await sendTeamRejectedEmail({
      to: 'captain@fitsixes.lk',
      captainName: 'Ruwan Fernando',
      teamName: 'Invalid Eleven',
      division: 'WOMENS_UNIVERSITY',
      notes: 'Ineligible squad.',
    });
    expect(rejectedRes).toEqual({ delivered: true, provider: 'console' });
  });
});
