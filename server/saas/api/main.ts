import { writeFileSync } from 'node:fs';
import { createApi, openapi } from './app';

async function main() {
  if (process.argv[2] === '--openapi') {
    const app = await createApi({});
    try {
      writeFileSync(process.argv[3], JSON.stringify(openapi(app), null, 2) + '\n');
    } finally {
      await app.close();
    }
    return;
  }
  const connectionString = process.env.SAAS_APP_URL;
  if (!connectionString) throw new Error('SAAS_APP_URL is required');
  const database = new URL(connectionString);
  if (database.username !== 'saas_app' || database.pathname !== '/saas_pilot')
    throw new Error('Expected the dedicated saas_app connection');
  const app = await createApi({ connectionString });
  app.enableShutdownHooks();
  await app.listen(Number(process.env.SAAS_PORT ?? 3100), '127.0.0.1');
}
void main();
