/** Answers kept in memory by IGDB id for `maxAgeMs`. Past `max` of them, the oldest goes. */
export class TimedCache<V> {
  private readonly kept = new Map<number, { at: number; value: V }>();
  private readonly max: number;
  private readonly maxAgeMs: number;
  private readonly now: () => number;

  constructor({ max, maxAgeMs, now = Date.now }: { max: number; maxAgeMs: number; now?: () => number }) {
    this.max = max;
    this.maxAgeMs = maxAgeMs;
    this.now = now;
  }

  get(id: number): V | undefined {
    const found = this.kept.get(id);
    return found && this.now() - found.at < this.maxAgeMs ? found.value : undefined;
  }

  set(id: number, value: V): void {
    // Deleted first: a Map keeps a replaced key in its old place, and the first one is the oldest.
    this.kept.delete(id);
    this.kept.set(id, { at: this.now(), value });
    const [oldest] = this.kept.keys();
    if (this.kept.size > this.max && oldest !== undefined) this.kept.delete(oldest);
  }
}
