import { access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { closeDatabase, openDatabase } from './config/database.js';
import { readConfig } from './config/env.js';

async function start() {
  const config = readConfig();
  const production = process.env.NODE_ENV === 'production';
  let clientDirectory;
  if (production) {
    if (!config.JWT_SECRET || !config.MONGODB_URI || !config.PUBLIC_ORIGIN) {
      throw new Error('Production requires JWT_SECRET, MONGODB_URI and PUBLIC_ORIGIN.');
    }
    await access(new URL('../../client/dist/index.html', import.meta.url)).catch(() => {
      throw new Error('Production client build is missing. Run npm run build first.');
    });
    clientDirectory = fileURLToPath(new URL('../../client/dist', import.meta.url));
  }
  const server = createApp({
    jwtSecret: config.JWT_SECRET,
    secureCookies: production,
    publicOrigin: config.PUBLIC_ORIGIN,
    trustLoopbackProxy: config.TRUST_LOOPBACK_PROXY,
    clientDirectory,
  }).listen(config.PORT, config.HOST);
  server.once('listening', () => {
    console.info(`NxtTraceIQ API listening on ${config.HOST}:${config.PORT}`);
    if (!config.MONGODB_URI) console.info('MongoDB is unconfigured. Readiness is unavailable.');
  });

  const database = openDatabase(config.MONGODB_URI).catch(() => {
    console.error('MongoDB connection failed. Check the configuration and restart the API.');
  });

  function shutdown() {
    server.close(async (error) => {
      try {
        await database;
        await closeDatabase();
      } catch {
        console.error('MongoDB shutdown failed.');
        process.exitCode = 1;
      }
      if (error) process.exitCode = 1;
    });
  }

  server.once('error', (error) => {
    console.error(`API listener failed: ${error.code || 'unknown error'}`);
    process.exitCode = 1;
    shutdown();
  });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
