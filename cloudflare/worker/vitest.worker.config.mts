import { defineConfig } from 'vitest/config';
import { cloudflareTest } from '@cloudflare/vitest-pool-workers';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: '../wrangler.toml' },
      // isolatedStorage: false — lets beforeAll() create schema once per file;
      // tests use unique IDs/codes so state doesn't bleed between them.
      isolatedStorage: false,
      // Secrets are not in wrangler.toml, so without this every test that
      // registers a user 500s in signJWT. Test-only value.
      // The APNS values are stand-ins so iOS devices count as reachable;
      // nothing is sent with them.
      miniflare: { bindings: {
        JWT_SECRET: 'test-only-jwt-secret',
        APNS_TEAM_ID: 'TESTTEAM00', APNS_KEY_ID: 'TESTKEY000', APNS_PRIVATE_KEY: 'test-only', APNS_BUNDLE_ID: 'blue.heirloom.app',
      } },
    }),
  ],
  test: {
    include: ['src/__tests__/**/*.worker.test.ts'],
    globalSetup: ['src/__tests__/helpers/global-setup.ts'],
  },
});
