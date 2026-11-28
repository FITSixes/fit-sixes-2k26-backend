import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UPLOAD_LIMITS } from '../../src/config/constants.js';
import { AppError, NotFoundError, ValidationError } from '../../src/lib/errors.js';

const mockEnv = {
  R2_ENDPOINT: 'https://test-account.r2.cloudflarestorage.com' as string | undefined,
  R2_ACCESS_KEY_ID: 'test-access-key' as string | undefined,
  R2_SECRET_ACCESS_KEY: 'test-secret-key' as string | undefined,
  R2_PUBLIC_BUCKET: 'fit-sixes-public',
  R2_PRIVATE_BUCKET: 'fit-sixes-private',
  CDN_BASE_URL: 'https://cdn.fitsixes.lk/',
};

const mockSend = vi.fn();
const mockGetSignedUrl = vi.fn();
const s3ClientInstances: unknown[] = [];

class MockS3Client {
  public readonly config: unknown;
  public readonly send = mockSend;

  constructor(config: unknown) {
    this.config = config;
    s3ClientInstances.push(config);
  }
}

class MockPutObjectCommand {
  public readonly input: unknown;
  constructor(input: unknown) {
    this.input = input;
  }
}

class MockGetObjectCommand {
  public readonly input: unknown;
  constructor(input: unknown) {
    this.input = input;
  }
}

class MockDeleteObjectCommand {
  public readonly input: unknown;
  constructor(input: unknown) {
    this.input = input;
  }
}

vi.mock('../../src/config/env.js', () => ({
  env: mockEnv,
}));

vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: MockS3Client,
  PutObjectCommand: MockPutObjectCommand,
  GetObjectCommand: MockGetObjectCommand,
  DeleteObjectCommand: MockDeleteObjectCommand,
}));

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: mockGetSignedUrl,
}));

const {
  createStagingUploadUrl,
  deleteObject,
  generatePrivateDownloadUrl,
  getObjectBuffer,
  resetR2ClientCache,
  uploadToPublicBucket,
} = await import('../../src/services/storage.service.js');

describe('storage.service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    s3ClientInstances.length = 0;
    mockEnv.R2_ENDPOINT = 'https://test-account.r2.cloudflarestorage.com';
    mockEnv.R2_ACCESS_KEY_ID = 'test-access-key';
    mockEnv.R2_SECRET_ACCESS_KEY = 'test-secret-key';
    mockEnv.R2_PUBLIC_BUCKET = 'fit-sixes-public';
    mockEnv.R2_PRIVATE_BUCKET = 'fit-sixes-private';
    mockEnv.CDN_BASE_URL = 'https://cdn.fitsixes.lk/';
    resetR2ClientCache();
  });

  describe('createStagingUploadUrl', () => {
    it('creates a short-lived presigned PUT URL under staging prefix in private bucket', async () => {
      mockGetSignedUrl.mockResolvedValueOnce('https://signed.r2.example/put');

      const result = await createStagingUploadUrl({
        contentType: 'image/png',
        contentLength: 2_048_000,
        keyPrefix: 'media/2026',
      });

      expect(result.uploadUrl).toBe('https://signed.r2.example/put');
      expect(result.bucket).toBe('fit-sixes-private');
      expect(result.expiresIn).toBe(300);
      expect(result.contentType).toBe('image/png');
      expect(result.maxBytes).toBe(UPLOAD_LIMITS.CMS_MAX_BYTES);
      expect(result.key).toMatch(/^staging\/media\/2026\/[A-Za-z0-9_-]{24}\.png$/);

      expect(s3ClientInstances).toHaveLength(1);
      expect(s3ClientInstances[0]).toEqual({
        region: 'auto',
        endpoint: 'https://test-account.r2.cloudflarestorage.com',
        credentials: {
          accessKeyId: 'test-access-key',
          secretAccessKey: 'test-secret-key',
        },
      });

      expect(mockGetSignedUrl).toHaveBeenCalledTimes(1);
      const [, command, options] = mockGetSignedUrl.mock.calls[0]!;
      expect(command).toBeInstanceOf(MockPutObjectCommand);
      expect((command as MockPutObjectCommand).input).toEqual({
        Bucket: 'fit-sixes-private',
        Key: result.key,
        ContentType: 'image/png',
        ContentLength: 2_048_000,
      });
      expect(options).toEqual({ expiresIn: 300 });
    });

    it('does not double-prefix keys when keyPrefix already starts with staging/', async () => {
      mockGetSignedUrl.mockResolvedValueOnce('https://signed.r2.example/put');

      const result = await createStagingUploadUrl({
        contentType: 'image/jpeg',
        contentLength: 1024,
        keyPrefix: '/staging/slips/',
      });

      expect(result.key).toMatch(/^staging\/slips\/[A-Za-z0-9_-]{24}\.jpg$/);
    });

    it('rejects unsupported content types with ValidationError', async () => {
      await expect(
        createStagingUploadUrl({
          contentType: 'text/html',
          contentLength: 512,
        }),
      ).rejects.toThrow(ValidationError);
      expect(mockGetSignedUrl).not.toHaveBeenCalled();
    });

    it('rejects non-positive contentLength with ValidationError', async () => {
      await expect(
        createStagingUploadUrl({
          contentType: 'image/webp',
          contentLength: 0,
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('rejects files exceeding 10 MB limit with 413 PAYLOAD_TOO_LARGE', async () => {
      await expect(
        createStagingUploadUrl({
          contentType: 'image/jpeg',
          contentLength: UPLOAD_LIMITS.CMS_MAX_BYTES + 1,
        }),
      ).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
      });
    });

    it('throws STORAGE_NOT_CONFIGURED when R2 credentials are missing', async () => {
      mockEnv.R2_ENDPOINT = undefined;
      resetR2ClientCache();

      await expect(
        createStagingUploadUrl({
          contentType: 'image/png',
          contentLength: 1024,
        }),
      ).rejects.toMatchObject({
        statusCode: 500,
        code: 'STORAGE_NOT_CONFIGURED',
      });
    });
  });

  describe('getObjectBuffer', () => {
    it('reads Body via transformToByteArray()', async () => {
      const payload = new Uint8Array([1, 2, 3, 4]);
      mockSend.mockResolvedValueOnce({
        Body: {
          transformToByteArray: vi.fn().mockResolvedValueOnce(payload),
        },
      });

      const buffer = await getObjectBuffer('fit-sixes-private', '/staging/test.jpg');

      expect(Buffer.isBuffer(buffer)).toBe(true);
      expect(buffer).toEqual(Buffer.from([1, 2, 3, 4]));
      const [command] = mockSend.mock.calls[0]!;
      expect(command).toBeInstanceOf(MockGetObjectCommand);
      expect((command as MockGetObjectCommand).input).toEqual({
        Bucket: 'fit-sixes-private',
        Key: 'staging/test.jpg',
      });
    });

    it('reads AsyncIterable Body streams', async () => {
      async function* streamChunks() {
        yield Uint8Array.from([10, 20]);
        yield Uint8Array.from([30, 40]);
      }
      mockSend.mockResolvedValueOnce({ Body: streamChunks() });

      const buffer = await getObjectBuffer('fit-sixes-private', 'staging/stream.bin');
      expect(buffer).toEqual(Buffer.from([10, 20, 30, 40]));
    });

    it('throws NotFoundError when object Body is empty', async () => {
      mockSend.mockResolvedValueOnce({ Body: undefined });

      await expect(getObjectBuffer('fit-sixes-private', 'missing.jpg')).rejects.toThrow(
        NotFoundError,
      );
    });

    it('rejects path-traversal object keys', async () => {
      await expect(getObjectBuffer('fit-sixes-private', '../secrets.txt')).rejects.toThrow(
        ValidationError,
      );
    });
  });

  describe('uploadToPublicBucket', () => {
    it('uploads to public bucket and returns normalized CDN URL', async () => {
      mockSend.mockResolvedValueOnce({});
      const body = Buffer.from('webp-bytes');

      const url = await uploadToPublicBucket('/media/2026/hero.webp', body, 'image/webp');

      expect(url).toBe('https://cdn.fitsixes.lk/media/2026/hero.webp');
      const [command] = mockSend.mock.calls[0]!;
      expect(command).toBeInstanceOf(MockPutObjectCommand);
      expect((command as MockPutObjectCommand).input).toEqual({
        Bucket: 'fit-sixes-public',
        Key: 'media/2026/hero.webp',
        Body: body,
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      });
    });
  });

  describe('deleteObject', () => {
    it('sends DeleteObjectCommand with normalized key', async () => {
      mockSend.mockResolvedValueOnce({});

      await deleteObject('fit-sixes-public', '/media/2026/old.webp');

      const [command] = mockSend.mock.calls[0]!;
      expect(command).toBeInstanceOf(MockDeleteObjectCommand);
      expect((command as MockDeleteObjectCommand).input).toEqual({
        Bucket: 'fit-sixes-public',
        Key: 'media/2026/old.webp',
      });
    });
  });

  describe('generatePrivateDownloadUrl', () => {
    it('generates a 60-second presigned GET URL for private bucket by default', async () => {
      mockGetSignedUrl.mockResolvedValueOnce('https://signed.r2.example/get-slip');

      const url = await generatePrivateDownloadUrl('slips/2026/team-1.pdf');

      expect(url).toBe('https://signed.r2.example/get-slip');
      const [, command, options] = mockGetSignedUrl.mock.calls[0]!;
      expect(command).toBeInstanceOf(MockGetObjectCommand);
      expect((command as MockGetObjectCommand).input).toEqual({
        Bucket: 'fit-sixes-private',
        Key: 'slips/2026/team-1.pdf',
      });
      expect(options).toEqual({ expiresIn: 60 });
    });

    it('supports custom expiry duration', async () => {
      mockGetSignedUrl.mockResolvedValueOnce('https://signed.r2.example/get-custom');

      const url = await generatePrivateDownloadUrl('slips/2026/team-1.pdf', 120);

      expect(url).toBe('https://signed.r2.example/get-custom');
      const [, , options] = mockGetSignedUrl.mock.calls[0]!;
      expect(options).toEqual({ expiresIn: 120 });
    });
  });

  it('exports AppError base class usage cleanly', () => {
    expect(new AppError('msg', 500, 'ERR')).toBeInstanceOf(AppError);
  });
});
