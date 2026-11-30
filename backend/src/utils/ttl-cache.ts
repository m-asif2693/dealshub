const MISS: unique symbol = Symbol('ttl-cache-miss');

/**
 * Small in-process cache with per-entry time-to-live, a size bound and
 * in-flight de-duplication (concurrent misses for the same key share one load).
 *
 * It is per process: multiple API instances each hold their own copy, so data cached
 * here must tolerate staleness up to the TTL.
 */
export class TtlCache<V> {
  private readonly entries = new Map<string, { value: V; expiresAt: number }>();
  private readonly inFlight = new Map<string, Promise<V>>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries = 1000,
    private readonly now: () => number = Date.now,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  has(key: string): boolean {
    return this.read(key) !== MISS;
  }

  get(key: string): V | undefined {
    const value = this.read(key);
    return value === MISS ? undefined : value;
  }

  set(key: string, value: V): void {
    if (this.ttlMs <= 0) return;
    if (!this.entries.has(key) && this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) this.entries.delete(oldestKey);
    }
    this.entries.set(key, { value, expiresAt: this.now() + this.ttlMs });
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
    this.inFlight.clear();
  }

  async getOrLoad(key: string, loader: () => Promise<V>): Promise<V> {
    const cached = this.read(key);
    if (cached !== MISS) return cached;

    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const load = loader()
      .then((value) => {
        this.set(key, value);
        return value;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });
    this.inFlight.set(key, load);
    return load;
  }

  private read(key: string): V | typeof MISS {
    const entry = this.entries.get(key);
    if (!entry) return MISS;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return MISS;
    }
    return entry.value;
  }
}
