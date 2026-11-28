import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { UPLOAD_LIMITS } from '../config/constants.js';
import { AppError, ValidationError } from '../lib/errors.js';

export const ALLOWED_RASTER_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type AllowedRasterMimeType = (typeof ALLOWED_RASTER_MIME_TYPES)[number];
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

const DEFAULT_WEBP_QUALITY = 80;

function isAllowedRasterMime(mime: string): mime is AllowedRasterMimeType {
  return (ALLOWED_RASTER_MIME_TYPES as readonly string[]).includes(mime);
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

  if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
    throw new ValidationError('Image buffer cannot be empty', [
      { field: 'file', issue: 'EMPTY_FILE', message: 'Uploaded image file is empty' },
    ]);
  }

  if (inputBuffer.length > maxBytes) {
    throw new AppError(
      `Image size exceeds maximum allowed limit of ${maxBytes} bytes`,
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
