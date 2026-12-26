import { mkdirSync } from "node:fs";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Screenshot } from "@zeta/shared";
import { errorMessage } from "./errors.ts";
import { providerImageUrl, sniffImage, writeAtomic } from "./images.ts";
import { log } from "./log.ts";
import type { GameProvider, ImageSize } from "./providers/types.ts";
import { HOUR } from "./time.ts";

type ScreenshotSize = Extract<ImageSize, "screenshot" | "screenshot-full">;

/** A game's list is asked for again after this. */
const LIST_MS = 6 * HOUR;
/** Most games whose list is kept in memory. */
const LISTS_MAX = 200;
/** Most room the kept pictures take up. Past it, the oldest go. */
const MAX_BYTES = 300 * 1024 * 1024;

/** Kept next to Discover's art (see ArtCache), under names it leaves alone. */
const FILE = /^(screenshot|screenshot-full)-[a-z0-9]{1,40}\.img$/;

/**
 * Screenshots of IGDB games. IGDB is asked for a game's list when its page
 * opens, and for a picture the first time it is shown; after that this server has it.
 */
export class Screenshots {
  private readonly lists = new Map<number, { at: number; shots: Screenshot[] }>();
  private readonly dir: string;
  private readonly maxBytes: number;
  private readonly now: () => number;
  /** A clean-up is running: pictures kept meanwhile wait for the next one. */
  private trimming = false;

  constructor(dir: string, { maxBytes = MAX_BYTES, now = Date.now }: { maxBytes?: number; now?: () => number } = {}) {
    this.dir = dir;
    this.maxBytes = maxBytes;
    this.now = now;
    mkdirSync(dir, { recursive: true });
  }

  async list(provider: GameProvider, igdbId: number): Promise<Screenshot[]> {
    const at = this.now();
    const cached = this.lists.get(igdbId);
    if (cached && at - cached.at < LIST_MS) return cached.shots;
    const shots = (await provider.screenshots(igdbId)).flatMap((id) => {
      const url = providerImageUrl("screenshot", id);
      const fullUrl = providerImageUrl("screenshot-full", id);
      return url && fullUrl ? [{ url, fullUrl }] : [];
    });
    // Oldest answer out first.
    this.lists.delete(igdbId);
    this.lists.set(igdbId, { at, shots });
    const [oldest] = this.lists.keys();
    if (this.lists.size > LISTS_MAX && oldest !== undefined) this.lists.delete(oldest);
    return shots;
  }

  /** The kept picture, else downloads and keeps it. */
  async get(provider: GameProvider, size: ScreenshotSize, imageId: string): Promise<Uint8Array<ArrayBuffer>> {
    const name = `${size}-${imageId}.img`;
    // Never a path: ids come from a URL.
    if (!FILE.test(name)) return provider.image(imageId, size);
    const file = join(this.dir, name);
    const kept = await readFile(file).catch(() => null);
    if (kept) return kept;
    const bytes = await provider.image(imageId, size);
    if (sniffImage(bytes)) await this.keep(file, bytes);
    return bytes;
  }

  /** A full disk must not cost me the picture that is already here, nor must it wait for the clean-up. */
  private async keep(file: string, bytes: Uint8Array): Promise<void> {
    try {
      await writeAtomic(this.dir, file, bytes);
    } catch (err) {
      log.warn(`Couldn't keep a screenshot: ${errorMessage(err)}`);
      return;
    }
    if (this.trimming) return;
    this.trimming = true;
    void this.trim()
      .catch((err: unknown) => log.warn(`Couldn't clean up old screenshots: ${errorMessage(err)}`))
      .finally(() => {
        this.trimming = false;
      });
  }

  private async trim(): Promise<void> {
    const files: { path: string; bytes: number; at: number }[] = [];
    for (const name of await readdir(this.dir)) {
      if (!FILE.test(name)) continue;
      const path = join(this.dir, name);
      const s = await stat(path).catch(() => null);
      if (s) files.push({ path, bytes: s.size, at: s.mtimeMs });
    }
    let total = files.reduce((sum, f) => sum + f.bytes, 0);
    for (const f of files.sort((a, b) => a.at - b.at)) {
      if (total <= this.maxBytes) return;
      await rm(f.path, { force: true });
      total -= f.bytes;
    }
  }
}
