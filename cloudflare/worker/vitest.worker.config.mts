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
      // registers a user 500s in signJWT, and the Ask loop refuses to store
      // anything unencrypted. Test-only values.
      miniflare: { bindings: { JWT_SECRET: 'test-only-jwt-secret', ENCRYPTION_MASTER_KEY: 'test-only-encryption-key' } },
    }),
  ],
  test: {
    include: ['src/__tests__/**/*.worker.test.ts'],
    globalSetup: ['src/__tests__/helpers/global-setup.ts'],
  },
});
