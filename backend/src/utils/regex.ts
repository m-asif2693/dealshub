/** Escapes user input for use inside a RegExp literal (prevents regex injection / ReDoS). */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive "contains" pattern for admin search boxes. */
export function containsPattern(value: string): RegExp {
  return new RegExp(escapeRegExp(value.trim()), 'i');
}
