/**
 * Staff accounts created in the dedicated E2E database by playwright.config.ts (through the
 * real `npm run admin:create` command). Test-only credentials for a throwaway database.
 */
export const E2E_STAFF_PASSWORD = "e2e-staff-password-not-a-secret";

export const E2E_ADMIN = { email: "e2e-admin@example.test", name: "E2E Admin", role: "super_admin" } as const;
export const E2E_REVIEWER = { email: "e2e-reviewer@example.test", name: "E2E Reviewer", role: "data_reviewer" } as const;

/** Service credential of the collectors in the E2E API (test-only, throwaway database). */
export const E2E_COLLECTOR_TOKEN = "e2e-collector-token-not-a-secret-0123456789";

/** The E2E API writes outgoing email (password reset) here as JSON files (MAIL_DRIVER=file). */
export const E2E_MAIL_DIR_NAME = "dealshub-e2e-mail";
