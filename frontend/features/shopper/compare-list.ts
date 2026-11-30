/**
 * The products a visitor picked for comparison, kept in this browser only (localStorage, guarded:
 * private windows and blocked storage simply start empty).
 */
export const COMPARE_LIMIT = 4;
const KEY = "dealshub:compare";
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const CHANGE_EVENT = "dealshub:compare-change";

/** The stored value as a string (a stable snapshot for useSyncExternalStore). */
export function compareListSnapshot(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

export function parseCompareList(raw: string): string[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string" && SLUG.test(item)).slice(-COMPARE_LIMIT) : [];
  } catch {
    return [];
  }
}

/** Notifies on changes from this tab and from other tabs. */
export function subscribeCompareList(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(CHANGE_EVENT, callback);
  };
}

export function writeCompareList(slugs: string[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(slugs.slice(-COMPARE_LIMIT)));
  } catch {
    // Storage unavailable: the comparison just isn't remembered.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
