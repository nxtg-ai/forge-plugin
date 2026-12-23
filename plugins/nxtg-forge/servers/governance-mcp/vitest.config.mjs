import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    testTimeout: 30000,
    // Only collect tests from tests/ — exclude __tests__/ which uses node:test runner
    include: ['tests/**/*.test.mjs'],
    // FORGE_TEST_MODE prevents index.mjs from blocking on stdio server.connect()
    env: {
      FORGE_TEST_MODE: '1',
      // Tests commit in temporary repositories. Someone who signs every commit (commit.gpgsign in their own
      // git config) must not need a key, or a prompt, for those. Same effect as `git -c commit.gpgsign=false`.
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'commit.gpgsign',
      GIT_CONFIG_VALUE_0: 'false',
    },
  },
});
