import { PutObjectCommand } from '@aws-sdk/client-s3';
import { and, eq, inArray, ne } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { nanoid } from 'nanoid';
import { UPLOAD_LIMITS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { db } from '../../db/index.js';
import { paymentSlips, teams, type Team } from '../../db/schema/index.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import {
  ALLOWED_PAYMENT_SLIP_MIME_TYPES,
  validateAndCleanPaymentSlip,
} from '../../services/image.service.js';
import {
  createStagingUploadUrl,
  deleteObject,
  generatePrivateDownloadUrl,
  getObjectBuffer,
  getR2Client,
} from '../../services/storage.service.js';
import type {
  AttachSlipBody,
  AttachSlipMetadataBody,
  PresignSlipBody,
} from './teams.schemas.js';
import {
  assertTeamAccess,
  toPublicPaymentSlip,
  type PublicPaymentSlip,
  type TeamActor,
} from './teams.service.js';

const PRIVATE_DOWNLOAD_EXPIRES_IN = 60;

export interface PresignSlipResult {
  uploadUrl: string;
  stagingKey: string;
  expiresIn: number;
  contentType: string;
  maxBytes: number;
}

export interface SlipDownloadUrlResult {
  downloadUrl: string;
  expiresIn: number;
}

function normalizeStagingSlipKey(rawKey: string): string {
  const trimmed = rawKey.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.includes('..') || !trimmed.startsWith('staging/')) {
    throw new ValidationError('Invalid staging object key', [
      {
        field: 'stagingKey',
        issue: 'INVALID_STAGING_KEY',
        message: 'stagingKey must reference an object inside the staging/ prefix',
      },
    ]);
  }
  return trimmed;
}

/** A team can be submitted before paying, so slips are accepted until it is approved. */
const SLIP_UPLOAD_STATUSES: Team['status'][] = [
  'DRAFT',
  'CHANGES_REQUESTED',
  'PENDING_VERIFICATION',
  'WAITLISTED',
];

function assertTeamEditableForSlip(team: Team, actor: TeamActor): void {
  assertTeamAccess(team, actor);

  if (actor.role !== 'ADMIN' && !SLIP_UPLOAD_STATUSES.includes(team.status)) {
    throw new ForbiddenError(
      'Payment slips can only be uploaded until the team is approved',
      'TEAM_NOT_EDITABLE',
    );
  }
}

async function persistValidatedPaymentSlip(
  team: Team,
  actor: TeamActor,
  metadata: AttachSlipMetadataBody,
  rawBuffer: Buffer,
  maxBytes: number,
): Promise<PublicPaymentSlip> {
  const validated = await validateAndCleanPaymentSlip(rawBuffer, maxBytes);
  const fileKey = `slips/${team.editionYear}/${team.id}/${nanoid(24)}.${validated.extension}`;

  const r2Client = getR2Client();
  await r2Client.send(
    new PutObjectCommand({
      Bucket: env.R2_PRIVATE_BUCKET,
      Key: fileKey,
      Body: validated.buffer,
      ContentType: validated.mimeType,
    }),
  );

  // A plan is paid once, so its slip is recorded on every plan team that is not approved yet.
  const planTeams = team.registrationGroupId
    ? await db
        .select({ id: teams.id })
        .from(teams)
        .where(
          and(
            eq(teams.registrationGroupId, team.registrationGroupId),
            inArray(teams.status, SLIP_UPLOAD_STATUSES),
            ne(teams.id, team.id),
          ),
        )
    : [];

  const createdSlips = await db
    .insert(paymentSlips)
    .values(
      [team.id, ...planTeams.map((planTeam) => planTeam.id)].map((teamId) => ({
        teamId,
        uploadedBy: actor.userId,
        fileKey,
        fileMimeType: validated.mimeType,
        fileSizeBytes: validated.sizeBytes,
        bankName: metadata.bankName,
        paymentMethod: metadata.paymentMethod,
        referenceNumber: metadata.referenceNumber,
        paidAmountLkr: metadata.paidAmountLkr,
        paidAt: new Date(metadata.paidAt),
        status: 'PENDING' as const,
      })),
    )
    .returning();
  const created = createdSlips.find((slip) => slip.teamId === team.id);

  if (!created) {
    throw new Error('Failed to create payment slip record');
  }

  return toPublicPaymentSlip(created);
}

/**
 * Generates a 5-minute presigned PUT URL for staging a payment slip up to 5 MB in the private R2 bucket.
 */
export async function presignPaymentSlip(
  teamId: string,
  actor: TeamActor,
  input: PresignSlipBody,
): Promise<PresignSlipResult> {
  const [team] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);

  if (!team) {
    throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
  }

  assertTeamEditableForSlip(team, actor);

  const staged = await createStagingUploadUrl({
    contentType: input.contentType,
    contentLength: input.contentLength,
    keyPrefix: 'staging/slips',
    maxBytes: UPLOAD_LIMITS.SLIP_MAX_BYTES,
    allowedContentTypes: ALLOWED_PAYMENT_SLIP_MIME_TYPES,
    bucket: env.R2_PRIVATE_BUCKET,
  });

  return {
    uploadUrl: staged.uploadUrl,
    stagingKey: staged.key,
    expiresIn: staged.expiresIn,
    contentType: staged.contentType,
    maxBytes: staged.maxBytes,
  };
}

/**
 * Validates magic bytes, strips image EXIF metadata, promotes the slip to private R2 storage, and records a PENDING slip.
 */
export async function attachPaymentSlipFromStaging(
  teamId: string,
  actor: TeamActor,
  input: AttachSlipBody,
  logger?: FastifyBaseLogger,
): Promise<PublicPaymentSlip> {
  const [team] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);

  if (!team) {
    throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
  }

  assertTeamEditableForSlip(team, actor);

  const stagingKey = normalizeStagingSlipKey(input.stagingKey);
  const rawBuffer = await getObjectBuffer(env.R2_PRIVATE_BUCKET, stagingKey);

  const created = await persistValidatedPaymentSlip(
    team,
    actor,
    input,
    rawBuffer,
    UPLOAD_LIMITS.SLIP_MAX_BYTES,
  );

  try {
    await deleteObject(env.R2_PRIVATE_BUCKET, stagingKey);
  } catch (err) {
    logger?.warn({ err, stagingKey }, 'Failed to delete staging payment slip object after promotion');
  }

  return created;
}

/**
 * Validates and attaches a direct multipart payment slip upload (<4 MB).
 */
export async function attachPaymentSlipFromBuffer(
  teamId: string,
  actor: TeamActor,
  metadata: AttachSlipMetadataBody,
  fileBuffer: Buffer,
): Promise<PublicPaymentSlip> {
  const [team] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);

  if (!team) {
    throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
  }

  assertTeamEditableForSlip(team, actor);

  return persistValidatedPaymentSlip(
    team,
    actor,
    metadata,
    fileBuffer,
    UPLOAD_LIMITS.MULTIPART_MAX_BYTES,
  );
}

/**
 * Issues a 60-second signed private download URL for a payment slip to the team owner or committee reviewers/admins.
 */
export async function getSlipDownloadUrl(
  slipId: string,
  actor: TeamActor,
): Promise<SlipDownloadUrlResult> {
  const [slip] = await db
    .select()
    .from(paymentSlips)
    .where(eq(paymentSlips.id, slipId))
    .limit(1);

  if (!slip) {
    throw new NotFoundError('Payment slip not found', 'SLIP_NOT_FOUND');
  }

  const [team] = await db.select().from(teams).where(eq(teams.id, slip.teamId)).limit(1);

  if (!team) {
    throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
  }

  assertTeamAccess(team, actor, { allowReviewer: true });

  const downloadUrl = await generatePrivateDownloadUrl(slip.fileKey, PRIVATE_DOWNLOAD_EXPIRES_IN);

  return {
    downloadUrl,
    expiresIn: PRIVATE_DOWNLOAD_EXPIRES_IN,
  };
}
