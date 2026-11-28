import { nanoid } from 'nanoid';
import { UPLOAD_LIMITS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import {
  ALLOWED_RASTER_MIME_TYPES,
  processImage,
  type ProcessedImageContentType,
} from '../../services/image.service.js';
import type { RevalidationLogger } from '../../services/revalidation.service.js';
import {
  createStagingUploadUrl,
  deleteObject,
  getObjectBuffer,
  uploadToPublicBucket,
} from '../../services/storage.service.js';
import type {
  FinalizeUploadMultipartBody,
  FinalizeUploadStagingBody,
  PresignUploadBody,
  UploadFolder,
} from './admin.schemas.js';
import { normalizeStagingKey } from './admin.utils.js';

const PARTNER_IMAGE_CONTENT_TYPES = [...ALLOWED_RASTER_MIME_TYPES, 'image/svg+xml'] as const;

export interface PresignCmsUploadResult {
  uploadUrl: string;
  stagingKey: string;
  bucket: string;
  expiresIn: number;
  contentType: string;
  maxBytes: number;
  folder: UploadFolder;
}

export interface FinalizedCmsUploadResult {
  url: string;
  width: number;
  height: number;
  contentType: ProcessedImageContentType;
}

async function processAndUploadCmsAsset(
  folder: UploadFolder,
  rawBuffer: Buffer,
  maxBytes: number,
): Promise<FinalizedCmsUploadResult> {
  const processed = await processImage(rawBuffer, {
    allowSvg: folder === 'partners',
    maxBytes,
  });

  const ext = processed.contentType === 'image/svg+xml' ? 'svg' : 'webp';
  const publicKey = `${folder}/${nanoid(24)}.${ext}`;
  const url = await uploadToPublicBucket(publicKey, processed.buffer, processed.contentType);

  return {
    url,
    width: processed.width,
    height: processed.height,
    contentType: processed.contentType,
  };
}

/**
 * Generates a presigned R2 staging PUT URL for general CMS assets (winners, partners, stats).
 */
export async function presignCmsAssetUpload(
  input: PresignUploadBody,
): Promise<PresignCmsUploadResult> {
  const allowedContentTypes =
    input.folder === 'partners' ? PARTNER_IMAGE_CONTENT_TYPES : ALLOWED_RASTER_MIME_TYPES;

  const presigned = await createStagingUploadUrl({
    contentType: input.contentType,
    contentLength: input.contentLength,
    keyPrefix: `staging/${input.folder}`,
    maxBytes: UPLOAD_LIMITS.CMS_MAX_BYTES,
    allowedContentTypes,
  });

  return {
    uploadUrl: presigned.uploadUrl,
    stagingKey: presigned.key,
    bucket: presigned.bucket,
    expiresIn: presigned.expiresIn,
    contentType: presigned.contentType,
    maxBytes: presigned.maxBytes,
    folder: input.folder,
  };
}

/**
 * Promotes a staged CMS asset into the public bucket without inserting a `media_assets` row.
 */
export async function finalizeCmsUploadFromStaging(
  input: FinalizeUploadStagingBody,
  logger?: RevalidationLogger,
): Promise<FinalizedCmsUploadResult> {
  const stagingKey = normalizeStagingKey(input.stagingKey);
  const rawBuffer = await getObjectBuffer(env.R2_PRIVATE_BUCKET, stagingKey);

  const result = await processAndUploadCmsAsset(
    input.folder,
    rawBuffer,
    UPLOAD_LIMITS.CMS_MAX_BYTES,
  );

  try {
    await deleteObject(env.R2_PRIVATE_BUCKET, stagingKey);
  } catch (err) {
    logger?.warn({ err, stagingKey }, 'Failed to delete staging asset after promotion');
  }

  return result;
}

/**
 * Processes an inline multipart CMS asset (<4 MB) and uploads it to the public bucket.
 */
export async function finalizeCmsUploadFromBuffer(
  input: FinalizeUploadMultipartBody,
  fileBuffer: Buffer,
): Promise<FinalizedCmsUploadResult> {
  return processAndUploadCmsAsset(input.folder, fileBuffer, UPLOAD_LIMITS.MULTIPART_MAX_BYTES);
}
