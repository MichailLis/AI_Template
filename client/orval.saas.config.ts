import { defineConfig } from 'orval';
export default defineConfig({
  memberships: {
    input: { target: '../server/saas/.prisma/openapi.json', filters: { tags: ['Memberships'] } },
    output: {
      target: 'src/shared/api/saas-client.ts',
      mode: 'single',
      client: 'axios-functions',
      formatter: 'prettier',
      override: {
        urlEncodeParameters: true,
        mutator: { path: './src/shared/api/saas-request.ts', name: 'saasRequest' },
      },
    },
  },
});
