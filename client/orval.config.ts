import { defineConfig } from 'orval';

export default defineConfig({
  api: {
    input: '../server/openapi.json',
    output: {
      mode: 'tags-split',
      target: 'src/shared/api/generated',
      schemas: { path: 'src/shared/api/model', splitByTags: true },
      client: 'react-query',
      httpClient: 'axios', // Явно указываем axios
      formatter: 'prettier',
      override: {
        mutator: {
          path: './src/shared/api/api.ts',
          name: 'customInstance',
        },
      },
    },
  },
});
