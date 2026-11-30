import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

/** @type {import('jest').Config} */
const config = {
  testEnvironment: "jsdom",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  testMatch: ["<rootDir>/tests/**/*.test.{ts,tsx}"],
  testPathIgnorePatterns: ["<rootDir>/node_modules/", "<rootDir>/.next/", "<rootDir>/e2e/"],
  moduleNameMapper: {
    // `server-only` throws outside React Server Components; tests import server modules directly.
    "^server-only$": "<rootDir>/tests/mocks/empty-module.ts",
    "^@/(.*)$": "<rootDir>/$1",
  },
  clearMocks: true,
};

export default createJestConfig(config);
