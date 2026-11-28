import type { UserRole } from '../config/constants.js';

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  emailVerified: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    requestId: string;
    user?: AuthenticatedUser;
  }
}
