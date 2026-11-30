import { hash, verify } from '@node-rs/argon2';

/**
 * Password hashing with argon2id (the library default) using OWASP's recommended minimum:
 * 19 MiB memory, 2 iterations, 1 degree of parallelism.
 */
const HASH_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

/** A few very common passwords that satisfy the length rule. */
const COMMON_PASSWORDS = new Set([
  '123456789012',
  '1234567890123',
  'password1234',
  'password12345',
  'passwordpassword',
  'qwertyuiop12',
  'qwertyuiop123',
  'iloveyou1234',
  'administrator',
  'administrator1',
  'letmein12345',
  'welcome12345',
  'changeme1234',
  'dealshub1234',
]);

/** NIST SP 800-63B recommends normalising Unicode before hashing. */
function normalizePassword(password: string): string {
  return password.normalize('NFKC');
}

/**
 * Returns the reasons a new password is unacceptable (empty when it is fine). Length beats
 * composition rules, so there are no "must contain a symbol" requirements.
 */
export function checkPasswordPolicy(password: string, context: { email?: string; name?: string } = {}): string[] {
  const problems: string[] = [];
  const normalized = normalizePassword(password);
  const lower = normalized.toLowerCase();

  if (normalized.length < PASSWORD_MIN_LENGTH) problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters`);
  if (normalized.length > PASSWORD_MAX_LENGTH) problems.push(`Use at most ${PASSWORD_MAX_LENGTH} characters`);
  if (normalized.trim().length === 0 || new Set(normalized).size < 5) {
    problems.push('Use a less repetitive password');
  }
  if (COMMON_PASSWORDS.has(lower)) problems.push('This password is too common');

  const emailLocalPart = context.email?.split('@')[0]?.toLowerCase();
  if (emailLocalPart && emailLocalPart.length >= 4 && lower.includes(emailLocalPart)) {
    problems.push('Do not include your email address in your password');
  }
  return problems;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(normalizePassword(password), HASH_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, normalizePassword(password));
  } catch {
    // Malformed hash: treat as a failed verification rather than a server error.
    return false;
  }
}

let dummyHash: Promise<string> | null = null;

/**
 * Spends the same time as a real verification when the account does not exist, so response
 * times do not reveal which email addresses are registered.
 */
export async function verifyAgainstDummyHash(password: string): Promise<void> {
  dummyHash ??= hash('dealshub-dummy-password-for-timing', HASH_OPTIONS);
  await verifyPassword(await dummyHash, password);
}
