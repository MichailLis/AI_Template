import { defineConfig } from 'orval';

const target = '../server/saas/.prisma/openapi.json';
const output = {
  mode: 'single',
  client: 'axios-functions',
  formatter: 'prettier',
  override: {
    urlEncodeParameters: true,
    mutator: { path: './src/shared/api/saas-request.ts', name: 'saasRequest' },
  },
} as const;

export default defineConfig({
  memberships: {
    input: { target, filters: { tags: ['Memberships'] } },
    output: { ...output, target: 'src/shared/api/saas-client.ts' },
  },
  student: {
    input: { target, filters: { operationIds: [/^public/] } },
    output: { ...output, target: 'src/shared/api/saas-student.ts' },
  },
  library: {
    input: {
      target,
      filters: {
        tags: ['Library', 'Workspace'],
        operationIds: [
          /^library/,
          'workspaceCreateTopic',
          'workspaceListLinks',
          'workspaceCreateLink',
        ],
      },
    },
    output: { ...output, target: 'src/shared/api/saas-library.ts' },
  },
});
