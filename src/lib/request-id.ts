import { nanoid } from 'nanoid';

export function generateRequestId(): string {
  return `req_${nanoid(24)}`;
}
