/**
 * Validates a post-sign-in destination taken from the URL (`/login?next=...`). Only same-site
 * paths are allowed, so the login page can never be used to send someone to another website.
 */
export function safeNextPath(value: unknown, fallback = "/admin"): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  // Control characters (including tabs/newlines browsers strip) could smuggle another origin.
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
  try {
    const url = new URL(value, "https://dealshub.invalid");
    if (url.origin !== "https://dealshub.invalid") return fallback;
    return `${url.pathname}${url.search}`;
  } catch {
    return fallback;
  }
}

export function loginPath(next?: string): string {
  return next && next !== "/admin" ? `/login?next=${encodeURIComponent(next)}` : "/login";
}
