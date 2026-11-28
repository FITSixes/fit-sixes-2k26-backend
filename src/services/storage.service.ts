import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { nanoid } from 'nanoid';
import { UPLOAD_LIMITS } from '../config/constants.js';
import { env } from '../config/env.js';
import { AppError, NotFoundError, ValidationError } from '../lib/errors.js';

const CONTENT_TYPE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
  'application/pdf': '.pdf',
};

export const DEFAULT_STAGING_CONTENT_TYPES = Object.keys(CONTENT_TYPE_EXTENSIONS);

const DEFAULT_PRESIGN_EXPIRES_IN = 300;
const DEFAULT_PRIVATE_DOWNLOAD_EXPIRES_IN = 60;

export interface CreateStagingUploadUrlInput {
  contentType: string;
  contentLength: number;
  keyPrefix?: string;
  expiresIn?: number;
  maxBytes?: number;
  allowedContentTypes?: readonly string[];
  bucket?: string;
}

export interface StagingUploadUrlResult {
  uploadUrl: string;
  key: string;
  bucket: string;
  expiresIn: number;
  contentType: string;
  maxBytes: number;
}

let cachedR2Client: S3Client | null = null;
let cachedEndpoint: string | undefined;
let cachedAccessKeyId: string | undefined;

export function getR2Client(): S3Client {
  const endpoint = env.R2_ENDPOINT;
  const accessKeyId = env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY;

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new AppError(
      'Cloudflare R2 storage is not configured',
      500,
      'STORAGE_NOT_CONFIGURED',
    );
  }

  if (
    cachedR2Client &&
    cachedEndpoint === endpoint &&
    cachedAccessKeyId === accessKeyId
  ) {
    return cachedR2Client;
  }

  cachedR2Client = new S3Client({
    region: 'auto',
    endpoint,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  });
  cachedEndpoint = endpoint;
  cachedAccessKeyId = accessKeyId;

  return cachedR2Client;
}

export function resetR2ClientCache(): void {
  cachedR2Client = null;
  cachedEndpoint = undefined;
  cachedAccessKeyId = undefined;
}

function normalizeObjectKey(key: string): string {
  const trimmed = key.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.includes('..')) {
    throw new ValidationError('Invalid storage object key', [
      { field: 'key', issue: 'INVALID_KEY', message: 'Storage key must be a valid relative path' },
    ]);
  }
  return trimmed;
}

function resolveStagingPrefix(keyPrefix?: string): string {
  const cleaned = (keyPrefix ?? 'staging').trim().replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned.includes('..')) {
    throw new ValidationError('Invalid storage key prefix', [
      { field: 'keyPrefix', issue: 'INVALID_PREFIX', message: 'Key prefix cannot contain ".."' },
    ]);
  }

  return cleaned === 'staging' || cleaned.startsWith('staging/')
    ? cleaned
    : `staging/${cleaned}`;
}

export async function createStagingUploadUrl(
  input: CreateStagingUploadUrlInput,
): Promise<StagingUploadUrlResult> {
  const normalizedType = input.contentType.trim().toLowerCase();
  const allowedTypes = input.allowedContentTypes ?? DEFAULT_STAGING_CONTENT_TYPES;
  const maxBytes = input.maxBytes ?? UPLOAD_LIMITS.CMS_MAX_BYTES;
  const expiresIn = input.expiresIn ?? DEFAULT_PRESIGN_EXPIRES_IN;

  if (!allowedTypes.includes(normalizedType)) {
    throw new ValidationError('Unsupported content type for staged upload', [
      {
        field: 'contentType',
        issue: 'UNSUPPORTED_CONTENT_TYPE',
        message: `Allowed content types: ${allowedTypes.join(', ')}`,
      },
    ]);
  }

  if (!Number.isFinite(input.contentLength) || input.contentLength <= 0) {
    throw new ValidationError('Content length must be a positive number', [
      {
        field: 'contentLength',
        issue: 'INVALID_CONTENT_LENGTH',
        message: 'contentLength must be greater than 0',
      },
    ]);
  }

  if (input.contentLength > maxBytes) {
    throw new AppError(
      `File size exceeds maximum allowed limit of ${maxBytes} bytes`,
      413,
      'PAYLOAD_TOO_LARGE',
      [
        {
          field: 'contentLength',
          issue: 'FILE_TOO_LARGE',
          message: `Maximum size is ${maxBytes} bytes`,
        },
      ],
    );
  }

  const bucket = input.bucket ?? env.R2_PRIVATE_BUCKET;
  const prefix = resolveStagingPrefix(input.keyPrefix);
  const extension = CONTENT_TYPE_EXTENSIONS[normalizedType] ?? '';
  const key = `${prefix}/${nanoid(24)}${extension}`;

  const client = getR2Client();
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: normalizedType,
    ContentLength: input.contentLength,
  });

  const uploadUrl = await getSignedUrl(client, command, { expiresIn });

  return {
    uploadUrl,
    key,
    bucket,
    expiresIn,
    contentType: normalizedType,
    maxBytes,
  };
}

async function streamBodyToBuffer(body: unknown): Promise<Buffer> {
  if (Buffer.isBuffer(body)) {
    return body;
  }

  if (body instanceof Uint8Array) {
    return Buffer.from(body);
  }

  if (
    typeof body === 'object' &&
    body !== null &&
    'transformToByteArray' in body &&
    typeof (body as { transformToByteArray: unknown }).transformToByteArray === 'function'
  ) {
    const bytes = await (body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    return Buffer.from(bytes);
  }

  if (
    typeof body === 'object' &&
    body !== null &&
    Symbol.asyncIterator in body
  ) {
    const chunks: Buffer[] = [];
    for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  throw new AppError('Unsupported storage object stream body', 500, 'STORAGE_READ_ERROR');
}

export async function getObjectBuffer(bucket: string, key: string): Promise<Buffer> {
  const normalizedKey = normalizeObjectKey(key);
  const client = getR2Client();

  const response = await client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: normalizedKey,
    }),
  );

  if (!response.Body) {
    throw new NotFoundError(`Storage object "${normalizedKey}" not found`, 'STORAGE_OBJECT_NOT_FOUND');
  }

  return streamBodyToBuffer(response.Body);
}

export async function uploadToPublicBucket(
  key: string,
  body: Buffer | Uint8Array,
  contentType: string,
  cacheControl = 'public, max-age=31536000, immutable',
): Promise<string> {
  const normalizedKey = normalizeObjectKey(key);
  const client = getR2Client();

  await client.send(
    new PutObjectCommand({
      Bucket: env.R2_PUBLIC_BUCKET,
      Key: normalizedKey,
      Body: body,
      ContentType: contentType,
      CacheControl: cacheControl,
    }),
  );

  const baseUrl = env.CDN_BASE_URL.replace(/\/+$/, '');
  return `${baseUrl}/${normalizedKey}`;
}

export async function deleteObject(bucket: string, key: string): Promise<void> {
  const normalizedKey = normalizeObjectKey(key);
  const client = getR2Client();

  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: normalizedKey,
    }),
  );
}

export async function generatePrivateDownloadUrl(
  fileKey: string,
  expiresIn = DEFAULT_PRIVATE_DOWNLOAD_EXPIRES_IN,
): Promise<string> {
  const normalizedKey = normalizeObjectKey(fileKey);
  const client = getR2Client();

  const command = new GetObjectCommand({
    Bucket: env.R2_PRIVATE_BUCKET,
    Key: normalizedKey,
  });

  return getSignedUrl(client, command, { expiresIn });
}
