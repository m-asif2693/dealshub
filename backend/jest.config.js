/**
 * Jest configuration for the DealsHub API.
 *
 * - TypeScript is transpiled with SWC (type-checking runs separately via `npm run typecheck`).
 * - Integration tests run against an in-memory MongoDB (mongodb-memory-server) started once in
 *   `globalSetup`, or against an external MongoDB when TEST_MONGODB_URI is set.
 *
 * @type {import('jest').Config}
 */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.ts$': [
      '@swc/jest',
      {
        jsc: { parser: { syntax: 'typescript' }, target: 'es2022' },
        module: { type: 'commonjs' },
        sourceMaps: 'inline',
      },
    ],
  },
  setupFiles: ['<rootDir>/tests/setup/test-env.ts'],
  globalSetup: '<rootDir>/tests/setup/global-setup.ts',
  globalTeardown: '<rootDir>/tests/setup/global-teardown.ts',
  clearMocks: true,
  restoreMocks: true,
  testTimeout: 30000,
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
    '!src/server.ts',
    '!src/jobs/worker.ts',
    '!src/database/seeds/seed.ts',
    '!src/database/sync-indexes.ts',
    '!src/cli/admin-create.ts',
    '!src/cli/admin-set-password.ts',
  ],
  coverageDirectory: 'coverage',
};
