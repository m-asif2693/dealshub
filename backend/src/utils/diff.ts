/** Plain JSON-like snapshot of a record, as stored in audit logs. */
export type Snapshot = Record<string, unknown>;

function normalize(value: unknown): unknown {
  if (value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (value !== null && typeof value === 'object') {
    // ObjectId and other BSON values expose toHexString / toJSON.
    const candidate = value as { toHexString?: () => string };
    if (typeof candidate.toHexString === 'function') return candidate.toHexString();
    if (Array.isArray(value)) return value.map(normalize);
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, normalize(v)]));
  }
  return value;
}

/** Converts dates and ObjectIds into JSON-safe values so snapshots compare and store cleanly. */
export function toSnapshot(value: Record<string, unknown>): Snapshot {
  return normalize(value) as Snapshot;
}

/**
 * Top-level differences between two snapshots: only the keys whose values changed, as
 * `{ previous, next }` pairs. Nested objects are compared as whole values.
 */
export function diffSnapshots(previous: Snapshot, next: Snapshot): { previous: Snapshot; next: Snapshot } | null {
  const before: Snapshot = {};
  const after: Snapshot = {};
  const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
  for (const key of keys) {
    const a = previous[key] ?? null;
    const b = next[key] ?? null;
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      before[key] = a;
      after[key] = b;
    }
  }
  return Object.keys(after).length === 0 ? null : { previous: before, next: after };
}
