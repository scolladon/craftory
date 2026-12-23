import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/signal-guard.ts'],
    // The tests start real processes: on a loaded machine, the default of 5 s ends a good one.
    testTimeout: 30_000,
    // The developer's own git settings must not decide a test.
    env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      thresholds: { lines: 80 },
    },
  },
});
