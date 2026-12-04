import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'src/__tests__/phase*.test.ts',
      'tests/visa-finder-and-gate.test.ts',
      'apps/web/src/lib/jobs/__tests__/directCareerCrawler.test.ts',
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@visapilot/shared': path.resolve(__dirname, './packages/shared/src/index.ts'),
      '@visapilot/resume': path.resolve(__dirname, './packages/resume/src/pdfRenderer.ts'),
      '@visapilot/ai': path.resolve(__dirname, './packages/ai/src/index.ts'),
      '@visapilot/config': path.resolve(__dirname, './packages/config/src/index.ts'),
    },
  },
});
