import { env } from '../config/env.js';

export interface RevalidationLogger {
  warn: (obj: unknown, msg?: string) => void;
  error: (obj: unknown, msg?: string) => void;
}

export interface TriggerRevalidationOptions {
  frontendUrl?: string;
  secret?: string;
  timeoutMs?: number;
  logger?: RevalidationLogger;
}

const DEFAULT_TIMEOUT_MS = 5000;

export async function triggerRevalidation(
  tags: string[],
  options: TriggerRevalidationOptions = {},
): Promise<boolean> {
  const uniqueTags = [...new Set(tags.map((tag) => tag.trim()).filter(Boolean))];
  if (uniqueTags.length === 0) {
    return false;
  }

  const frontendUrl = (options.frontendUrl ?? env.FRONTEND_URL).trim();
  const secret = (options.secret ?? env.REVALIDATION_SECRET).trim();

  if (!frontendUrl || !secret) {
    return false;
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const endpoint = `${frontendUrl.replace(/\/+$/, '')}/api/revalidate`;
  const logger = options.logger;

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-revalidation-secret': secret,
      },
      body: JSON.stringify({ tags: uniqueTags }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      const message = `Revalidation webhook returned HTTP ${response.status} for tags [${uniqueTags.join(', ')}]`;
      if (logger) {
        logger.warn({ status: response.status, tags: uniqueTags, endpoint }, message);
      } else {
        console.error(message);
      }
      return false;
    }

    return true;
  } catch (err) {
    const message = `Revalidation webhook request failed for tags [${uniqueTags.join(', ')}]`;
    if (logger) {
      logger.error({ err, tags: uniqueTags, endpoint }, message);
    } else {
      console.error(message, err);
    }
    return false;
  }
}
