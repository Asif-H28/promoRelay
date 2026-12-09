import { env } from './config/env.js';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDb } from './config/db.js';
import { startDispatcher, stopDispatcher } from './services/dispatcher.js';
import { prepareOrganizations } from './services/orgs.js';

await connectDb(env.mongoUri);
await prepareOrganizations();

const app = createApp();
const server = app.listen(env.port, () => {
  console.log(`[server] PromoRelay listening on port ${env.port}`);
});

startDispatcher();

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, finishing the current batch and shutting down`);
  server.close();
  await stopDispatcher();
  await mongoose.disconnect();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
