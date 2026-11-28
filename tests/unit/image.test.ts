import { fileTypeFromBuffer } from 'file-type';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/lib/errors.js';
import { processImage, sanitizeSvg } from '../../src/services/image.service.js';

async function createSampleImage(
  format: 'jpeg' | 'png' | 'webp',
  width = 120,
  height = 80,
): Promise<Buffer> {
  const pipeline = sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 32, g: 128, b: 220 },
    },
  });

  if (format === 'jpeg') {
    return pipeline.jpeg({ quality: 90 }).toBuffer();
  }
  if (format === 'png') {
    return pipeline.png().toBuffer();
  }
  return pipeline.webp({ quality: 90 }).toBuffer();
}

describe('image.service', () => {
  describe('processImage (raster pipeline)', () => {
    it('auto-rotates via EXIF, strips EXIF metadata, and transcodes JPEG to WebP', async () => {
      const baseJpeg = await sharp({
        create: {
          width: 120,
          height: 80,
          channels: 3,
          background: { r: 200, g: 60, b: 40 },
        },
      })
        .jpeg()
        .withMetadata({
          orientation: 6, // 90 deg CW rotation -> 120x80 becomes 80x120
          exif: {
            IFD0: {
              Make: 'FitSixesCamera',
              Model: 'FS-1',
            },
          },
        })
        .toBuffer();

      const inputMeta = await sharp(baseJpeg).metadata();
      expect(inputMeta.exif).toBeDefined();
      expect(inputMeta.orientation).toBe(6);

      const result = await processImage(baseJpeg);

      expect(result.contentType).toBe('image/webp');
      expect(result.width).toBe(80);
      expect(result.height).toBe(120);

      const detected = await fileTypeFromBuffer(result.buffer);
      expect(detected?.mime).toBe('image/webp');

      const outputMeta = await sharp(result.buffer).metadata();
      expect(outputMeta.format).toBe('webp');
      expect(outputMeta.exif).toBeUndefined();
      expect(outputMeta.orientation).toBeUndefined();
    });

    it('transcodes PNG buffers to WebP with accurate dimensions', async () => {
      const pngBuffer = await createSampleImage('png', 64, 48);

      const result = await processImage(pngBuffer);

      expect(result.contentType).toBe('image/webp');
      expect(result.width).toBe(64);
      expect(result.height).toBe(48);

      const detected = await fileTypeFromBuffer(result.buffer);
      expect(detected?.mime).toBe('image/webp');
    });

    it('processes WebP buffers cleanly', async () => {
      const webpBuffer = await createSampleImage('webp', 100, 50);

      const result = await processImage(webpBuffer);

      expect(result.contentType).toBe('image/webp');
      expect(result.width).toBe(100);
      expect(result.height).toBe(50);
    });

    it('rejects empty buffers with ValidationError', async () => {
      await expect(processImage(Buffer.alloc(0))).rejects.toThrow(ValidationError);
    });

    it('rejects buffers exceeding maxBytes with 413 PAYLOAD_TOO_LARGE', async () => {
      const pngBuffer = await createSampleImage('png', 20, 20);

      await expect(processImage(pngBuffer, { maxBytes: 10 })).rejects.toMatchObject({
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
      });
    });

    it('rejects spoofed/non-image files via magic-byte inspection', async () => {
      const fakeJpeg = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n', 'utf8');

      await expect(processImage(fakeJpeg)).rejects.toThrow(ValidationError);

      const plainText = Buffer.from('not really an image', 'utf8');
      await expect(processImage(plainText)).rejects.toThrow(ValidationError);
    });
  });

  describe('SVG handling', () => {
    const cleanSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40"><rect width="120" height="40" fill="#111"/></svg>',
      'utf8',
    );

    it('rejects SVG when allowSvg is false (default)', async () => {
      await expect(processImage(cleanSvg)).rejects.toThrow(ValidationError);
    });

    it('accepts and sanitizes SVG when allowSvg is true', async () => {
      const dirtySvg = Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" onload="alert(1)">
          <script>alert("xss")</script>
          <foreignObject><div>evil</div></foreignObject>
          <a href="javascript:alert(2)"><rect width="100" height="50" onclick="steal()" fill="#000"/></a>
        </svg>`,
        'utf8',
      );

      const result = await processImage(dirtySvg, { allowSvg: true });

      expect(result.contentType).toBe('image/svg+xml');
      const output = result.buffer.toString('utf8');
      expect(output).not.toMatch(/<script/i);
      expect(output).not.toMatch(/<foreignObject/i);
      expect(output).not.toMatch(/onload=/i);
      expect(output).not.toMatch(/onclick=/i);
      expect(output).not.toMatch(/javascript:/i);
      expect(output).toContain('<rect');
    });

    it('rejects invalid non-SVG text even when allowSvg is true', async () => {
      const invalid = Buffer.from('<html><body>not svg</body></html>', 'utf8');
      await expect(processImage(invalid, { allowSvg: true })).rejects.toThrow(ValidationError);
      expect(() => sanitizeSvg(invalid)).toThrow(ValidationError);
    });
  });
});
