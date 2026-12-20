import 'dotenv/config';

import { createApp, runApp } from './app.js';
import { loadConfig } from './config.js';
import { WolvesvilleError } from './core/errors.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await createApp(config);

  let shuttingDown = false;
  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('\nShutting down...');
    await app.shutdown();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());

  await runApp(app, config);
}

main().catch((err: unknown) => {
  if (err instanceof WolvesvilleError) {
    console.error(`Wolvesville error: ${err.message}`);
  } else {
    console.error(err instanceof Error ? err.message : String(err));
  }
  process.exit(1);
});
