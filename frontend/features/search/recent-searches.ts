/**
 * Recent searches, kept only in this browser (never sent to the server). Storage can be
 * unavailable (private windows, blocked site data), so every access is guarded.
 */
const STORAGE_KEY = "dealshub.recentSearches";
export const MAX_RECENT_SEARCHES = 5;

export function readRecentSearches(): string[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string" && item.trim() !== "").slice(0, MAX_RECENT_SEARCHES) : [];
  } catch {
    return [];
  }
}

/** Puts a search first (once, ignoring case) and returns the updated list. */
export function rememberSearch(query: string): string[] {
  const trimmed = query.trim().slice(0, 100);
  if (!trimmed) return readRecentSearches();
  const next = [trimmed, ...readRecentSearches().filter((item) => item.toLowerCase() !== trimmed.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Not remembered; searching still works.
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
