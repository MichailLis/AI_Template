import { defineConfig } from 'prisma/config';

// Only the isolated installer supplies this URL. Do not load server/.env here.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.SAAS_DATABASE_URL },
});
