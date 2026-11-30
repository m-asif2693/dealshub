/**
 * Loads a local `.env` file into `process.env` for local development.
 *
 * Import this module FIRST in every process entrypoint (API server, worker, CLI scripts),
 * before anything that reads configuration. Containers and CI inject real environment
 * variables instead, and variables already present in the environment are never overridden.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const envFile = resolve(process.cwd(), '.env');

if (process.env.NODE_ENV !== 'test' && existsSync(envFile)) {
  process.loadEnvFile(envFile);
}
