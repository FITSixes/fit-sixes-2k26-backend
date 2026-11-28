import { seedAdmin } from './seed-admin.js';
import { seedDevData } from './seed-dev-data.js';
import { seedEventConfig } from './seed-event-config.js';

async function main(): Promise<void> {
  const includeDev = process.argv.includes('--dev');
  console.log(`[seed] Starting database seed (dev=${includeDev})`);

  const adminUserId = await seedAdmin();
  await seedEventConfig(adminUserId);

  if (includeDev) {
    await seedDevData(adminUserId);
  }

  console.log('[seed] Completed successfully');
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error: unknown) => {
    console.error('[seed] Failed:', error);
    process.exit(1);
  });
