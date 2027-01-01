import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

const runIntegrationTests = process.env.VIBESDK_RUN_INTEGRATION_TESTS === '1';

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: './test/worker-entry.ts',
      wrangler: { configPath: './wrangler.test.jsonc' },
      miniflare: {
        compatibilityDate: '2024-12-12',
        compatibilityFlags: [
          'nodejs_compat',
          // Production has this by default through its later compatibility date.
          // Without it, workerd reports rejections that are handled a few
          // microtasks later, and Vitest fails the run on them.
          'unhandled_rejection_after_microtask_checkpoint',
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      'bun:test': 'vitest',
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      shared: fileURLToPath(new URL('./shared', import.meta.url)),
      worker: fileURLToPath(new URL('./worker', import.meta.url)),
    },
  },
  test: {
    globals: true,
    // The Cloudflare plugin drops the source maps of modules that Vitest reads
    // from its file cache. Failures then point at the wrong line, and reading
    // `error.stack` is slow enough for the fuzz tests to time out.
    fsModuleCache: false,
    include: ['**/*.{test,spec}.{js,ts,jsx,tsx}'],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.git/**',
      '**/worker/api/routes/**',
      '**/test/worker-entry.ts',
      '**/container/monitor-cli.test.ts',
      '**/cf-git/**',
      '**/sdk/test/**', // SDK tests run with bun test, not vitest
      ...(runIntegrationTests ? [] : ['**/sdk/test/integration/**']),
    ],
  },
});