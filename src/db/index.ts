import { Client, neon, neonConfig } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import { drizzle as drizzleHttp } from 'drizzle-orm/neon-http';
import { drizzle as drizzleServerless, type NeonDatabase } from 'drizzle-orm/neon-serverless';
import ws from 'ws';
import { env } from '../config/env.js';
import * as schema from './schema/index.js';

const httpClient = neon(env.DATABASE_URL);

export const db = drizzleHttp(httpClient, { schema });
export type Database = typeof db;
export type TransactionDatabase = Parameters<
  Parameters<NeonDatabase<typeof schema>['transaction']>[0]
>[0];

export async function withTransaction<T>(
  fn: (tx: TransactionDatabase) => Promise<T>,
): Promise<T> {
  neonConfig.webSocketConstructor = ws;
  const client = new Client({ connectionString: env.DATABASE_URL });
  await client.connect();
  try {
    const wsDb = drizzleServerless(client, { schema });
    return await wsDb.transaction(fn);
  } finally {
    await client.end();
  }
}

export async function pingDatabase(): Promise<void> {
  await db.execute(sql`SELECT 1`);
}
