import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { UPLOAD_LIMITS } from '../config/constants.js';
import { AppError, ValidationError } from '../lib/errors.js';

export const ALLOWED_RASTER_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const ALLOWED_PAYMENT_SLIP_MIME_TYPES = [
  ...ALLOWED_RASTER_MIME_TYPES,
  'application/pdf',
] as const;

export type AllowedRasterMimeType = (typeof ALLOWED_RASTER_MIME_TYPES)[number];
export type AllowedPaymentSlipMimeType = (typeof ALLOWED_PAYMENT_SLIP_MIME_TYPES)[number];
export type PaymentSlipExtension = 'jpg' | 'png' | 'webp' | 'pdf';
export type ProcessedImageContentType = 'image/webp' | 'image/svg+xml';

export interface ProcessImageOptions {
  allowSvg?: boolean;
  quality?: number;
  maxBytes?: number;
}

export interface ProcessedImageResult {
  buffer: Buffer;
  width: number;
  height: number;
  contentType: ProcessedImageContentType;
}

export interface ValidatedPaymentSlipResult {
  buffer: Buffer;
  mimeType: AllowedPaymentSlipMimeType;
  sizeBytes: number;
  extension: PaymentSlipExtension;
}

const DEFAULT_WEBP_QUALITY = 80;
const DEFAULT_SLIP_JPEG_QUALITY = 90;
const DEFAULT_SLIP_WEBP_QUALITY = 90;
const PDF_MAGIC_PREFIX = Buffer.from('%PDF-', 'ascii');

const RASTER_SLIP_FORMAT_CONFIG: Record<
  AllowedRasterMimeType,
  {
    extension: Exclude<PaymentSlipExtension, 'pdf'>;
    clean: (pipeline: ReturnType<typeof sharp>) => Promise<Buffer>;
  }
> = {
  'image/jpeg': {
    extension: 'jpg',
    clean: (pipeline) => pipeline.jpeg({ quality: DEFAULT_SLIP_JPEG_QUALITY }).toBuffer(),
  },
  'image/png': {
    extension: 'png',
    clean: (pipeline) => pipeline.png().toBuffer(),
  },
  'image/webp': {
    extension: 'webp',
    clean: (pipeline) => pipeline.webp({ quality: DEFAULT_SLIP_WEBP_QUALITY }).toBuffer(),
  },
};

function isAllowedRasterMime(mime: string): mime is AllowedRasterMimeType {
  return (ALLOWED_RASTER_MIME_TYPES as readonly string[]).includes(mime);
}

function assertBufferWithinLimit(inputBuffer: Buffer, maxBytes: number, subject: string): void {
  if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
    throw new ValidationError(`${subject} buffer cannot be empty`, [
      { field: 'file', issue: 'EMPTY_FILE', message: `Uploaded ${subject.toLowerCase()} file is empty` },
    ]);
  }

  if (inputBuffer.length > maxBytes) {
    throw new AppError(
      `${subject} size exceeds maximum allowed limit of ${maxBytes} bytes`,
      413,
      'PAYLOAD_TOO_LARGE',
      [
        {
          field: 'file',
          issue: 'FILE_TOO_LARGE',
          message: `Maximum allowed size is ${maxBytes} bytes`,
        },
      ],
    );
  }
}

function isLikelySvg(text: string): boolean {
  const stripped = text
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .trim();

  return /^<svg[\s>]/i.test(stripped) && /<\/svg>\s*$/i.test(stripped);
}

export function sanitizeSvg(svgBuffer: Buffer): Buffer {
  const raw = svgBuffer.toString('utf8');
  if (!isLikelySvg(raw)) {
    throw new ValidationError('Invalid SVG document', [
      { field: 'file', issue: 'INVALID_IMAGE', message: 'File is not a valid SVG image' },
    ]);
  }

  let sanitized = raw
    // Remove dangerous active elements and embedded scripts/HTML
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(iframe|object|embed|applet)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(iframe|object|embed|applet)\b[^>]*\/>/gi, '')
    // Remove inline event handlers (e.g. onload=..., onclick=...)
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Neutralize javascript: / vbscript: / data:text/html URIs in attributes
    .replace(
      /\s+(href|xlink:href|src|action|formaction)\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi,
      '',
    )
    // Remove CSS expression() or javascript: inside style attributes or <style> tags
    .replace(/expression\s*\([^)]*\)/gi, '')
    .replace(/javascript\s*:/gi, '');

  sanitized = sanitized.trim();

  if (!isLikelySvg(sanitized)) {
    throw new ValidationError('SVG content failed security sanitization', [
      { field: 'file', issue: 'UNSAFE_SVG', message: 'SVG markup could not be safely sanitized' },
    ]);
  }

  return Buffer.from(sanitized, 'utf8');
}

export async function processImage(
  inputBuffer: Buffer,
  options: ProcessImageOptions = {},
): Promise<ProcessedImageResult> {
  const maxBytes = options.maxBytes ?? UPLOAD_LIMITS.CMS_MAX_BYTES;
  const quality = options.quality ?? DEFAULT_WEBP_QUALITY;
  const allowSvg = options.allowSvg ?? false;

  assertBufferWithinLimit(inputBuffer, maxBytes, 'Image');

  const detected = await fileTypeFromBuffer(inputBuffer);

  if (detected && isAllowedRasterMime(detected.mime)) {
    try {
      // .rotate() auto-orients using EXIF Orientation; sharp strips EXIF/metadata unless keepMetadata() is called.
      const { data, info } = await sharp(inputBuffer)
        .rotate()
        .webp({ quality })
        .toBuffer({ resolveWithObject: true });

      return {
        buffer: data,
        width: info.width,
        height: info.height,
        contentType: 'image/webp',
      };
    } catch {
      throw new ValidationError('Failed to decode or process image', [
        {
          field: 'file',
          issue: 'CORRUPT_IMAGE',
          message: 'The uploaded image could not be decoded',
        },
      ]);
    }
  }

  const couldBeTextSvg =
    allowSvg &&
    (!detected || detected.mime === 'application/xml' || detected.mime === 'text/xml');

  if (couldBeTextSvg) {
    const sanitized = sanitizeSvg(inputBuffer);
    let width = 0;
    let height = 0;

    try {
      const metadata = await sharp(sanitized).metadata();
      width = metadata.width ?? 0;
      height = metadata.height ?? 0;
    } catch {
      // Some valid SVGs lack rasterizable dimensions or viewBox; return 0x0 if metadata extraction fails
    }

    return {
      buffer: sanitized,
      width,
      height,
      contentType: 'image/svg+xml',
    };
  }

  const detectedMime = detected?.mime ?? 'unknown';
  throw new ValidationError(
    `Unsupported image type (${detectedMime}). Allowed types: JPEG, PNG, WebP${allowSvg ? ', SVG' : ''}`,
    [
      {
        field: 'file',
        issue: 'UNSUPPORTED_MEDIA_TYPE',
        message: `Detected file type "${detectedMime}" is not permitted`,
      },
    ],
  );
}

/**
 * Validates a payment slip payload via magic bytes (JPEG, PNG, WebP, or PDF), enforces size limits,
 * strips EXIF/orientation metadata from raster images while preserving their format, and leaves valid PDFs untouched.
 */
export async function validateAndCleanPaymentSlip(
  inputBuffer: Buffer,
  maxBytes: number = UPLOAD_LIMITS.SLIP_MAX_BYTES,
): Promise<ValidatedPaymentSlipResult> {
  assertBufferWithinLimit(inputBuffer, maxBytes, 'Payment slip');

  const detected = await fileTypeFromBuffer(inputBuffer);

  if (detected && isAllowedRasterMime(detected.mime)) {
    const formatConfig = RASTER_SLIP_FORMAT_CONFIG[detected.mime];
    let cleanedBuffer: Buffer;

    try {
      // .rotate() auto-orients using EXIF Orientation; sharp strips EXIF/metadata unless keepMetadata() is called.
      cleanedBuffer = await formatConfig.clean(sharp(inputBuffer).rotate());
    } catch {
      throw new ValidationError('Failed to decode or process payment slip image', [
        {
          field: 'file',
          issue: 'CORRUPT_IMAGE',
          message: 'The uploaded payment slip image could not be decoded',
        },
      ]);
    }

    assertBufferWithinLimit(cleanedBuffer, maxBytes, 'Payment slip');

    return {
      buffer: cleanedBuffer,
      mimeType: detected.mime,
      sizeBytes: cleanedBuffer.length,
      extension: formatConfig.extension,
    };
  }

  if (
    detected?.mime === 'application/pdf' &&
    inputBuffer.subarray(0, PDF_MAGIC_PREFIX.length).equals(PDF_MAGIC_PREFIX)
  ) {
    return {
      buffer: inputBuffer,
      mimeType: 'application/pdf',
      sizeBytes: inputBuffer.length,
      extension: 'pdf',
    };
  }

  const detectedMime = detected?.mime ?? 'unknown';
  throw new ValidationError(
    `Unsupported payment slip type (${detectedMime}). Allowed types: JPEG, PNG, WebP, PDF`,
    [
      {
        field: 'file',
        issue: 'UNSUPPORTED_MEDIA_TYPE',
        message: `Detected file type "${detectedMime}" is not permitted for payment slips`,
      },
    ],
  );
}
